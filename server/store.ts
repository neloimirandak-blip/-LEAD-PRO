import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AdminActivityLog,
  AdminUser,
  CommercialStatus,
  DashboardMetrics,
  Lead,
  LeadAnswer,
  LeadDetailDTO,
  LeadFilterParams,
  LeadNote,
  LeadStatusHistory,
  Product,
  ProductWithStats,
  QualificationRule,
  Question,
  QuestionOption,
  QuestionnaireQuestionSnapshot,
  QuestionnaireVersion,
} from '../shared/types.ts';
import { slugify } from '../shared/types.ts';
import { hashPassword, hashToken, safeCompareStrings, verifyPassword } from './security.ts';
import { CloudflareD1Client, getCloudflareD1Config } from './cloudflare-d1.ts';
import { loadDatabaseFromD1, syncDatabaseToD1 } from './d1-sync.ts';

interface SessionRecord {
  tokenHash: string;
  adminId: string;
  adminEmail: string;
  adminName: string;
  expiresAt: string;
  createdAt: string;
}

interface PasswordResetRecord {
  tokenHash: string;
  adminId: string;
  expiresAt: string;
  used: boolean;
  createdAt: string;
}

interface LeadProDatabase {
  leadSequence: number;
  admin_users: AdminUser[];
  products: Product[];
  leads: Lead[];
  questions: Question[];
  question_options: QuestionOption[];
  questionnaire_versions: QuestionnaireVersion[];
  lead_answers: LeadAnswer[];
  qualification_rules: QualificationRule[];
  lead_status_history: LeadStatusHistory[];
  lead_notes: LeadNote[];
  admin_activity_logs: AdminActivityLog[];
  sessions: SessionRecord[];
  password_reset_tokens: PasswordResetRecord[];
  idempotency_keys: Record<string, { leadId: string; createdAt: string }>;
}

const DB_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DB_DIR, 'leadpro-db.json');

function createSeedDatabase(): LeadProDatabase {
  const now = new Date().toISOString();
  const productId = crypto.randomUUID();
  const q1Id = crypto.randomUUID();
  const q2Id = crypto.randomUUID();
  const q3Id = crypto.randomUUID();

  const questions: Question[] = [
    {
      id: q1Id,
      productId: null,
      prompt: 'A resolução deste problema é uma prioridade para si neste momento?',
      type: 'yes_no',
      orderIndex: 1,
      isActive: true,
      isRequired: true,
      scaleMin: 0,
      scaleMax: 10,
      roleKey: 'q1_priority',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: q2Id,
      productId: null,
      prompt: 'Está disposto a investir em si mesmo para encontrar uma solução para este problema neste momento?',
      type: 'yes_no',
      orderIndex: 2,
      isActive: true,
      isRequired: true,
      scaleMin: 0,
      scaleMax: 10,
      roleKey: 'q2_invest',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: q3Id,
      productId: null,
      prompt: 'De 0 a 10, quão importante é para si solucionar este problema hoje?',
      type: 'scale',
      orderIndex: 3,
      isActive: true,
      isRequired: true,
      scaleMin: 0,
      scaleMax: 10,
      roleKey: 'q3_score',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const rules: QualificationRule[] = [
    {
      id: crypto.randomUUID(),
      productId: null,
      categoryName: 'QUENTE',
      description: 'Ambas as respostas anteriores são SIM e nota entre 7 e 10.',
      priority: 1,
      isActive: true,
      color: 'crimson',
      q1Mode: 'SIM',
      q2Mode: 'SIM',
      comboMode: 'both_yes',
      scoreMin: 7,
      scoreMax: 10,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      productId: null,
      categoryName: 'MORNO',
      description: 'Uma resposta SIM e outra NÃO, com nota entre 5 e 7.',
      priority: 2,
      isActive: true,
      color: 'amber',
      q1Mode: 'ANY',
      q2Mode: 'ANY',
      comboMode: 'one_yes',
      scoreMin: 5,
      scoreMax: 7,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      productId: null,
      categoryName: 'FRIO',
      description: 'Ambas as respostas anteriores são NÃO e nota entre 0 e 4.',
      priority: 3,
      isActive: true,
      color: 'blue',
      q1Mode: 'NAO',
      q2Mode: 'NAO',
      comboMode: 'both_no',
      scoreMin: 0,
      scoreMax: 4,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const questionSnapshots: QuestionnaireQuestionSnapshot[] = questions.map((q) => ({
    id: q.id,
    prompt: q.prompt,
    type: q.type,
    orderIndex: q.orderIndex,
    isRequired: q.isRequired,
    scaleMin: q.scaleMin,
    scaleMax: q.scaleMax,
    roleKey: q.roleKey ?? null,
    options: [],
  }));

  const versionId = crypto.randomUUID();
  const initialVersion: QuestionnaireVersion = {
    id: versionId,
    productId,
    versionNumber: 1,
    questions: questionSnapshots,
    rules: rules.map((r) => ({ ...r })),
    createdAt: now,
    createdBy: 'Sistema',
  };

  const defaultProduct: Product = {
    id: productId,
    name: 'Campanha Principal',
    slug: 'campanha-principal',
    description: 'Diagnóstico rápido de qualificação para potenciais clientes.',
    imageUrl: '/src/assets/images/leadpro_default_cover_1798637992868.jpg',
    category: 'Geral',
    salesUrl: '',
    isActive: true,
    isDefault: true,
    isDeleted: false,
    activeVersionId: versionId,
    useGlobalQuestions: true,
    createdAt: now,
    updatedAt: now,
  };

  return {
    leadSequence: 0,
    admin_users: [],
    products: [defaultProduct],
    leads: [],
    questions,
    question_options: [],
    questionnaire_versions: [initialVersion],
    lead_answers: [],
    qualification_rules: rules,
    lead_status_history: [],
    lead_notes: [],
    admin_activity_logs: [],
    sessions: [],
    password_reset_tokens: [],
    idempotency_keys: {},
  };
}

class LeadProStore {
  private data: LeadProDatabase | null = null;
  private d1: CloudflareD1Client | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private initPromise: Promise<void> | null = null;

  async init(): Promise<void> {
    if (this.data) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const d1Config = getCloudflareD1Config();
      if (d1Config) {
        const client = new CloudflareD1Client(d1Config);
        await client.ensureSchema();
        const existing = await loadDatabaseFromD1(client);
        this.d1 = client;
        if (existing) {
          this.data = existing;
        } else {
          this.data = createSeedDatabase();
          await syncDatabaseToD1(client, this.data);
        }
        console.log('Lead Pro conectado à base de dados Cloudflare D1.');
        return;
      }

      await fs.mkdir(DB_DIR, { recursive: true });
      try {
        const raw = await fs.readFile(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<LeadProDatabase>;
        const seed = createSeedDatabase();
        this.data = {
          ...seed,
          ...parsed,
          idempotency_keys: parsed.idempotency_keys ?? {},
          sessions: parsed.sessions ?? [],
          password_reset_tokens: parsed.password_reset_tokens ?? [],
        };
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'ENOENT') {
          this.data = createSeedDatabase();
          await this.persistNow();
        } else {
          console.error('Failed to read database file, aborting load:', err);
          throw new Error('Falha ao inicializar a base de dados do servidor.', { cause: err });
        }
      }
    })();

    return this.initPromise;
  }

  private get db(): LeadProDatabase {
    if (!this.data) {
      throw new Error('Base de dados ainda não inicializada.');
    }
    return this.data;
  }

  private async persistNow(): Promise<void> {
    if (this.d1 && this.data) {
      await syncDatabaseToD1(this.d1, this.data);
      return;
    }
    const payload = JSON.stringify(this.data, null, 2);
    const tmpFile = `${DB_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fs.writeFile(tmpFile, payload, 'utf8');
    await fs.rename(tmpFile, DB_FILE);
  }

  async save(): Promise<void> {
    this.writeChain = this.writeChain
      .then(() => this.persistNow())
      .catch((err) => {
        console.error('Database write failed:', err);
        throw err;
      });
    return this.writeChain;
  }

  // ---------- Auth ----------
  getEnvAdminConfig(): { email: string; password: string } | null {
    const envPassword = (process.env.ADMIN_PASSWORD || '').trim();
    if (!envPassword) return null;
    const envEmail = (process.env.ADMIN_EMAIL || 'admin@leadpro.local').trim().toLowerCase();
    return { email: envEmail, password: envPassword };
  }

  getAuthStatus(): { needsSetup: boolean; envManaged: boolean; adminEmailHint: string | null } {
    const envAdmin = this.getEnvAdminConfig();
    if (envAdmin) {
      return { needsSetup: false, envManaged: true, adminEmailHint: null };
    }
    const needsSetup = this.db.admin_users.length === 0;
    return { needsSetup, envManaged: false, adminEmailHint: null };
  }

  async setupFirstAdmin(name: string, email: string, password: string): Promise<AdminUser> {
    if (this.getEnvAdminConfig()) {
      throw new Error('O acesso de administrador já está configurado por variável de ambiente.');
    }
    if (this.db.admin_users.length > 0) {
      throw new Error('O administrador principal já foi configurado.');
    }
    const { hash, salt } = hashPassword(password);
    const now = new Date().toISOString();
    const admin: AdminUser = {
      id: crypto.randomUUID(),
      name: name.trim(),
      email: email.trim().toLowerCase(),
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    };
    this.db.admin_users.push(admin);
    this.addActivityLog(admin.id, admin.email, 'admin_setup', 'admin_users', admin.id, 'Conta de administrador principal configurada.', 'internal');
    await this.save();
    return admin;
  }

  async authenticateAdmin(email: string, password: string): Promise<{ id: string; name: string; email: string } | null> {
    const normalizedEmail = email.trim().toLowerCase();
    const envAdmin = this.getEnvAdminConfig();
    if (envAdmin) {
      const emailMatches = safeCompareStrings(normalizedEmail, envAdmin.email);
      const passMatches = safeCompareStrings(password, envAdmin.password);
      if (emailMatches && passMatches) {
        return { id: 'env-admin', name: 'Administrador', email: envAdmin.email };
      }
      return null;
    }

    const user = this.db.admin_users.find((u) => u.email.toLowerCase() === normalizedEmail);
    if (!user) return null;
    const valid = verifyPassword(password, user.passwordHash, user.passwordSalt);
    if (!valid) return null;
    user.lastLoginAt = new Date().toISOString();
    await this.save();
    return { id: user.id, name: user.name, email: user.email };
  }

  async changeAdminPassword(adminId: string, currentPassword: string, newPassword: string): Promise<boolean> {
    if (adminId === 'env-admin') {
      throw new Error('A palavra-passe gerida por variável de ambiente deve ser alterada nas definições do servidor.');
    }
    const user = this.db.admin_users.find((u) => u.id === adminId);
    if (!user) return false;
    if (!verifyPassword(currentPassword, user.passwordHash, user.passwordSalt)) {
      return false;
    }
    const { hash, salt } = hashPassword(newPassword);
    user.passwordHash = hash;
    user.passwordSalt = salt;
    user.updatedAt = new Date().toISOString();
    // Invalidate other sessions? Keep current session active in caller or let caller re-login
    await this.save();
    return true;
  }

  async createSession(admin: { id: string; name: string; email: string }, rawToken: string): Promise<void> {
    const now = new Date();
    const expires = new Date(now.getTime() + 12 * 60 * 60 * 1000); // 12h
    // Clean expired
    this.db.sessions = this.db.sessions.filter((s) => new Date(s.expiresAt).getTime() > now.getTime());
    this.db.sessions.push({
      tokenHash: hashToken(rawToken),
      adminId: admin.id,
      adminEmail: admin.email,
      adminName: admin.name,
      expiresAt: expires.toISOString(),
      createdAt: now.toISOString(),
    });
    await this.save();
  }

  getSession(rawToken: string): SessionRecord | null {
    const targetHash = hashToken(rawToken);
    const now = Date.now();
    const session = this.db.sessions.find((s) => safeCompareStrings(s.tokenHash, targetHash));
    if (!session) return null;
    if (new Date(session.expiresAt).getTime() <= now) return null;
    return session;
  }

  async deleteSession(rawToken: string): Promise<void> {
    const targetHash = hashToken(rawToken);
    this.db.sessions = this.db.sessions.filter((s) => !safeCompareStrings(s.tokenHash, targetHash));
    await this.save();
  }

  async createPasswordResetToken(email: string): Promise<string | null> {
    const user = this.db.admin_users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!user) return null;
    const rawToken = crypto.randomBytes(24).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + 15 * 60 * 1000);
    this.db.password_reset_tokens.push({
      tokenHash: hashToken(rawToken),
      adminId: user.id,
      expiresAt: expires.toISOString(),
      used: false,
      createdAt: now.toISOString(),
    });
    await this.save();
    return rawToken;
  }

  async consumePasswordResetToken(rawToken: string, newPassword: string): Promise<boolean> {
    const targetHash = hashToken(rawToken);
    const now = Date.now();
    const record = this.db.password_reset_tokens.find(
      (r) => !r.used && safeCompareStrings(r.tokenHash, targetHash) && new Date(r.expiresAt).getTime() > now,
    );
    if (!record) return false;
    const user = this.db.admin_users.find((u) => u.id === record.adminId);
    if (!user) return false;

    const { hash, salt } = hashPassword(newPassword);
    user.passwordHash = hash;
    user.passwordSalt = salt;
    user.updatedAt = new Date().toISOString();
    record.used = true;
    // Invalidate all existing sessions for security
    this.db.sessions = this.db.sessions.filter((s) => s.adminId !== user.id);
    await this.save();
    return true;
  }

  // ---------- Activity Logs ----------
  addActivityLog(
    adminId: string | null,
    adminEmail: string,
    action: string,
    entityType: string,
    entityId: string | null,
    details: string,
    ipAddress: string,
  ): void {
    this.db.admin_activity_logs.unshift({
      id: crypto.randomUUID(),
      adminId,
      adminEmail,
      action,
      entityType,
      entityId,
      details,
      ipAddress,
      createdAt: new Date().toISOString(),
    });
    if (this.db.admin_activity_logs.length > 500) {
      this.db.admin_activity_logs.length = 500;
    }
  }

  getActivityLogs(limit = 100): AdminActivityLog[] {
    return this.db.admin_activity_logs.slice(0, Math.min(limit, 500));
  }

  // ---------- Questions & Rules ----------
  getQuestions(productId: string | null): Array<Question & { options: QuestionOption[] }> {
    const qs = this.db.questions
      .filter((q) => q.productId === productId)
      .sort((a, b) => a.orderIndex - b.orderIndex);
    return qs.map((q) => ({
      ...q,
      options: this.db.question_options
        .filter((o) => o.questionId === q.id)
        .sort((a, b) => a.orderIndex - b.orderIndex),
    }));
  }

  getEffectiveQuestionsForProduct(product: Product): Array<Question & { options: QuestionOption[] }> {
    const specific = this.getQuestions(product.id).filter((q) => q.isActive);
    if (!product.useGlobalQuestions && specific.length > 0) {
      return specific;
    }
    return this.getQuestions(null).filter((q) => q.isActive);
  }

  getRules(productId: string | null): QualificationRule[] {
    return this.db.qualification_rules
      .filter((r) => r.productId === productId)
      .sort((a, b) => a.priority - b.priority);
  }

  getEffectiveRulesForProduct(product: Product): QualificationRule[] {
    const specific = this.getRules(product.id);
    if (!product.useGlobalQuestions && specific.length > 0) {
      return specific;
    }
    return this.getRules(null);
  }

  createQuestionnaireVersionSnapshot(productId: string | null, createdBy: string): QuestionnaireVersion {
    const now = new Date().toISOString();
    let effectiveQuestions: Array<Question & { options: QuestionOption[] }>;
    let effectiveRules: QualificationRule[];

    if (productId) {
      const product = this.db.products.find((p) => p.id === productId);
      if (!product) {
        throw new Error('Produto não encontrado.');
      }
      effectiveQuestions = this.getEffectiveQuestionsForProduct(product);
      effectiveRules = this.getEffectiveRulesForProduct(product);
    } else {
      effectiveQuestions = this.getQuestions(null).filter((q) => q.isActive);
      effectiveRules = this.getRules(null);
    }

    const existingVersions = this.db.questionnaire_versions.filter((v) => v.productId === productId);
    const maxVersion = existingVersions.reduce((acc, v) => Math.max(acc, v.versionNumber), 0);

    const version: QuestionnaireVersion = {
      id: crypto.randomUUID(),
      productId,
      versionNumber: maxVersion + 1,
      questions: effectiveQuestions.map((q) => ({
        id: q.id,
        prompt: q.prompt,
        type: q.type,
        orderIndex: q.orderIndex,
        isRequired: q.isRequired,
        scaleMin: q.scaleMin,
        scaleMax: q.scaleMax,
        roleKey: q.roleKey ?? null,
        options: q.options.map((o) => ({
          id: o.id,
          label: o.label,
          value: o.value,
          orderIndex: o.orderIndex,
        })),
      })),
      rules: effectiveRules.map((r) => ({ ...r })),
      createdAt: now,
      createdBy,
    };

    this.db.questionnaire_versions.push(version);
    if (productId) {
      const prod = this.db.products.find((p) => p.id === productId);
      if (prod) {
        prod.activeVersionId = version.id;
        prod.updatedAt = now;
      }
    } else {
      // Also bump active version on every product using global questions so historical snapshots remain immutable
      for (const prod of this.db.products) {
        if (prod.useGlobalQuestions && !prod.isDeleted) {
          const pVersions = this.db.questionnaire_versions.filter((v) => v.productId === prod.id);
          const pMax = pVersions.reduce((acc, v) => Math.max(acc, v.versionNumber), 0);
          const prodVersion: QuestionnaireVersion = {
            ...version,
            id: crypto.randomUUID(),
            productId: prod.id,
            versionNumber: pMax + 1,
          };
          this.db.questionnaire_versions.push(prodVersion);
          prod.activeVersionId = prodVersion.id;
          prod.updatedAt = now;
        }
      }
    }
    return version;
  }

  getActiveVersionForProduct(product: Product): QuestionnaireVersion {
    if (product.activeVersionId) {
      const found = this.db.questionnaire_versions.find((v) => v.id === product.activeVersionId);
      if (found) return found;
    }
    return this.createQuestionnaireVersionSnapshot(product.id, 'Sistema');
  }

  getVersionById(versionId: string): QuestionnaireVersion | null {
    return this.db.questionnaire_versions.find((v) => v.id === versionId) ?? null;
  }

  async replaceQuestions(
    productId: string | null,
    items: Array<{
      id?: string;
      prompt: string;
      type: Question['type'];
      orderIndex: number;
      isActive: boolean;
      isRequired: boolean;
      scaleMin?: number;
      scaleMax?: number;
      roleKey?: Question['roleKey'];
      options?: Array<{ id?: string; label: string; value?: string }>;
    }>,
    adminEmail: string,
  ): Promise<{ version: QuestionnaireVersion; questions: Array<Question & { options: QuestionOption[] }> }> {
    const now = new Date().toISOString();

    if (productId) {
      const product = this.db.products.find((p) => p.id === productId);
      if (!product) throw new Error('Produto não encontrado.');
      product.useGlobalQuestions = false;
      product.updatedAt = now;
    }

    // Keep track of old question IDs for this scope to replace options cleanly
    const oldQuestionIds = new Set(
      this.db.questions.filter((q) => q.productId === productId).map((q) => q.id),
    );
    this.db.questions = this.db.questions.filter((q) => q.productId !== productId);
    this.db.question_options = this.db.question_options.filter((o) => !oldQuestionIds.has(o.questionId));

    const sortedItems = [...items].sort((a, b) => a.orderIndex - b.orderIndex);
    sortedItems.forEach((item, idx) => {
      const qId = item.id && item.id.length > 8 ? item.id : crypto.randomUUID();
      const q: Question = {
        id: qId,
        productId,
        prompt: item.prompt.trim(),
        type: item.type,
        orderIndex: idx + 1,
        isActive: item.isActive,
        isRequired: item.isRequired,
        scaleMin: Number.isFinite(item.scaleMin) ? Number(item.scaleMin) : 0,
        scaleMax: Number.isFinite(item.scaleMax) ? Number(item.scaleMax) : 10,
        roleKey: item.roleKey ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.db.questions.push(q);

      if (item.type === 'multiple_choice' && Array.isArray(item.options)) {
        item.options.forEach((opt, oIdx) => {
          if (!opt.label.trim()) return;
          this.db.question_options.push({
            id: opt.id && opt.id.length > 8 ? opt.id : crypto.randomUUID(),
            questionId: qId,
            label: opt.label.trim(),
            value: (opt.value || slugify(opt.label) || `opt-${oIdx + 1}`).trim(),
            orderIndex: oIdx + 1,
          });
        });
      }
    });

    const version = this.createQuestionnaireVersionSnapshot(productId, adminEmail);
    await this.save();
    return { version, questions: this.getQuestions(productId) };
  }

  async replaceRules(
    productId: string | null,
    rulesInput: Array<{
      id?: string;
      categoryName: string;
      description: string;
      priority: number;
      isActive: boolean;
      color: QualificationRule['color'];
      q1Mode: QualificationRule['q1Mode'];
      q2Mode: QualificationRule['q2Mode'];
      comboMode: QualificationRule['comboMode'];
      scoreMin: number;
      scoreMax: number;
    }>,
    adminEmail: string,
  ): Promise<{ rules: QualificationRule[]; version: QuestionnaireVersion }> {
    const now = new Date().toISOString();
    this.db.qualification_rules = this.db.qualification_rules.filter((r) => r.productId !== productId);

    const newRules: QualificationRule[] = rulesInput.map((r, idx) => ({
      id: r.id && r.id.length > 8 ? r.id : crypto.randomUUID(),
      productId,
      categoryName: r.categoryName.trim().toUpperCase(),
      description: r.description.trim(),
      priority: Number.isFinite(r.priority) ? r.priority : idx + 1,
      isActive: r.isActive,
      color: r.color || 'slate',
      q1Mode: r.q1Mode,
      q2Mode: r.q2Mode,
      comboMode: r.comboMode,
      scoreMin: r.scoreMin,
      scoreMax: r.scoreMax,
      createdAt: now,
      updatedAt: now,
    }));

    this.db.qualification_rules.push(...newRules);
    const version = this.createQuestionnaireVersionSnapshot(productId, adminEmail);
    await this.save();
    return { rules: this.getRules(productId), version };
  }

  // ---------- Products ----------
  private ensureUniqueSlug(base: string, excludeProductId?: string): string {
    const root = slugify(base) || 'campanha';
    let candidate = root;
    let counter = 2;
    while (this.db.products.some((p) => p.slug === candidate && p.id !== excludeProductId)) {
      candidate = `${root}-${counter++}`;
    }
    return candidate;
  }

  getProducts(includeDeleted = false): ProductWithStats[] {
    return this.db.products
      .filter((p) => (includeDeleted ? true : !p.isDeleted))
      .map((p) => {
        const productLeads = this.db.leads.filter((l) => l.productId === p.id);
        const version = p.activeVersionId
          ? this.db.questionnaire_versions.find((v) => v.id === p.activeVersionId)
          : null;
        return {
          ...p,
          totalLeads: productLeads.length,
          hotLeads: productLeads.filter((l) => l.currentClassification === 'QUENTE').length,
          warmLeads: productLeads.filter((l) => l.currentClassification === 'MORNO').length,
          coldLeads: productLeads.filter((l) => l.currentClassification === 'FRIO').length,
          unclassifiedLeads: productLeads.filter((l) => l.currentClassification === 'POR CLASSIFICAR').length,
          purchasedLeads: productLeads.filter((l) => l.commercialStatus === 'Já comprou').length,
          questionsCount: version ? version.questions.length : this.getEffectiveQuestionsForProduct(p).length,
          versionNumber: version ? version.versionNumber : 1,
        };
      })
      .sort((a, b) => (a.isDefault === b.isDefault ? b.createdAt.localeCompare(a.createdAt) : a.isDefault ? -1 : 1));
  }

  getProductById(id: string): Product | null {
    return this.db.products.find((p) => p.id === id) ?? null;
  }

  getProductBySlug(slug: string): Product | null {
    return this.db.products.find((p) => p.slug === slug && !p.isDeleted) ?? null;
  }

  getDefaultProduct(): Product | null {
    const def = this.db.products.find((p) => p.isDefault && p.isActive && !p.isDeleted);
    if (def) return def;
    return this.db.products.find((p) => p.isActive && !p.isDeleted) ?? null;
  }

  async createProduct(
    input: {
      name: string;
      slug?: string;
      description: string;
      imageUrl?: string | null;
      category: string;
      salesUrl: string;
      isActive?: boolean;
      useGlobalQuestions?: boolean;
    },
    adminEmail: string,
  ): Promise<ProductWithStats> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const slug = this.ensureUniqueSlug(input.slug || input.name);

    const product: Product = {
      id,
      name: input.name.trim(),
      slug,
      description: input.description.trim(),
      imageUrl: input.imageUrl?.trim() || null,
      category: input.category.trim() || 'Geral',
      salesUrl: input.salesUrl.trim(),
      isActive: input.isActive !== undefined ? input.isActive : true,
      isDefault: false,
      isDeleted: false,
      activeVersionId: null,
      useGlobalQuestions: input.useGlobalQuestions !== undefined ? input.useGlobalQuestions : true,
      createdAt: now,
      updatedAt: now,
    };

    this.db.products.push(product);
    this.createQuestionnaireVersionSnapshot(product.id, adminEmail);
    await this.save();
    return this.getProducts(false).find((p) => p.id === id)!;
  }

  async updateProduct(
    id: string,
    patch: Partial<{
      name: string;
      slug: string;
      description: string;
      imageUrl: string | null;
      category: string;
      salesUrl: string;
      isActive: boolean;
      isDefault: boolean;
      useGlobalQuestions: boolean;
    }>,
    adminEmail: string,
  ): Promise<ProductWithStats | null> {
    const product = this.db.products.find((p) => p.id === id && !p.isDeleted);
    if (!product) return null;

    if (patch.name !== undefined) product.name = patch.name.trim();
    if (patch.slug !== undefined && patch.slug.trim()) {
      product.slug = this.ensureUniqueSlug(patch.slug.trim(), id);
    }
    if (patch.description !== undefined) product.description = patch.description.trim();
    if (patch.imageUrl !== undefined) product.imageUrl = patch.imageUrl ? patch.imageUrl.trim() : null;
    if (patch.category !== undefined) product.category = patch.category.trim() || 'Geral';
    if (patch.salesUrl !== undefined) product.salesUrl = patch.salesUrl.trim();
    if (patch.isActive !== undefined) product.isActive = patch.isActive;
    if (patch.isDefault === true) {
      for (const p of this.db.products) p.isDefault = false;
      product.isDefault = true;
    }
    if (patch.useGlobalQuestions !== undefined && patch.useGlobalQuestions !== product.useGlobalQuestions) {
      product.useGlobalQuestions = patch.useGlobalQuestions;
      this.createQuestionnaireVersionSnapshot(product.id, adminEmail);
    }
    product.updatedAt = new Date().toISOString();
    await this.save();
    return this.getProducts(false).find((p) => p.id === id) ?? null;
  }

  async softDeleteProduct(id: string): Promise<boolean> {
    const product = this.db.products.find((p) => p.id === id && !p.isDeleted);
    if (!product) return false;
    product.isDeleted = true;
    product.isActive = false;
    if (product.isDefault) {
      product.isDefault = false;
      const next = this.db.products.find((p) => !p.isDeleted && p.isActive);
      if (next) next.isDefault = true;
    }
    product.updatedAt = new Date().toISOString();
    await this.save();
    return true;
  }

  // ---------- Leads ----------
  findIdempotentLead(key: string): Lead | null {
    const entry = this.db.idempotency_keys[key];
    if (!entry) return null;
    return this.db.leads.find((l) => l.id === entry.leadId) ?? null;
  }

  findRecentDuplicateLead(productId: string, email: string, phoneNormalized: string, windowMinutes = 10): Lead | null {
    const cutoff = Date.now() - windowMinutes * 60 * 1000;
    const normalizedEmail = email.trim().toLowerCase();
    return (
      this.db.leads.find(
        (l) =>
          l.productId === productId &&
          new Date(l.createdAt).getTime() >= cutoff &&
          (l.email.toLowerCase() === normalizedEmail || (phoneNormalized.length >= 8 && l.phoneNormalized === phoneNormalized)),
      ) ?? null
    );
  }

  async createLeadWithAnswers(input: {
    product: Product;
    version: QuestionnaireVersion;
    fullName: string;
    email: string;
    phone: string;
    phoneNormalized: string;
    score: number | null;
    classification: string;
    source: string;
    utmSource: string | null;
    utmMedium: string | null;
    utmCampaign: string | null;
    answers: Array<{
      questionId: string;
      questionPromptSnapshot: string;
      questionTypeSnapshot: Question['type'];
      answerValue: string;
      answerLabel: string;
    }>;
    idempotencyKey?: string;
  }): Promise<Lead> {
    const now = new Date().toISOString();
    this.db.leadSequence += 1;
    const shortCode = `LP-${String(this.db.leadSequence).padStart(4, '0')}`;
    const leadId = crypto.randomUUID();

    const lead: Lead = {
      id: leadId,
      shortCode,
      productId: input.product.id,
      productNameSnapshot: input.product.name,
      productSlugSnapshot: input.product.slug,
      questionnaireVersionId: input.version.id,
      fullName: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      phoneNormalized: input.phoneNormalized,
      score: input.score,
      originalClassification: input.classification,
      currentClassification: input.classification,
      commercialStatus: 'Novo lead',
      source: input.source,
      utmSource: input.utmSource,
      utmMedium: input.utmMedium,
      utmCampaign: input.utmCampaign,
      nextAction: null,
      nextActionDate: null,
      createdAt: now,
      updatedAt: now,
    };

    this.db.leads.unshift(lead);

    for (const ans of input.answers) {
      this.db.lead_answers.push({
        id: crypto.randomUUID(),
        leadId,
        questionId: ans.questionId,
        questionnaireVersionId: input.version.id,
        questionPromptSnapshot: ans.questionPromptSnapshot,
        questionTypeSnapshot: ans.questionTypeSnapshot,
        answerValue: ans.answerValue,
        answerLabel: ans.answerLabel,
        createdAt: now,
      });
    }

    this.db.lead_status_history.push({
      id: crypto.randomUUID(),
      leadId,
      field: 'classification',
      previousValue: '—',
      newValue: input.classification,
      note: `Classificação automática atribuída (Versão v${input.version.versionNumber}).`,
      changedBy: 'Sistema',
      createdAt: now,
    });

    if (input.idempotencyKey) {
      this.db.idempotency_keys[input.idempotencyKey] = { leadId, createdAt: now };
      // Prune old keys (> 24h)
      const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
      for (const [k, v] of Object.entries(this.db.idempotency_keys)) {
        if (new Date(v.createdAt).getTime() < dayAgo) {
          delete this.db.idempotency_keys[k];
        }
      }
    }

    await this.save();
    return lead;
  }

  filterLeads(params: LeadFilterParams): { items: Lead[]; total: number; page: number; pageSize: number } {
    const search = (params.search || '').trim().toLowerCase();
    const page = Math.max(1, Number(params.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(params.pageSize) || 25));

    const fromTime = params.dateFrom ? new Date(`${params.dateFrom}T00:00:00.000Z`).getTime() : null;
    const toTime = params.dateTo ? new Date(`${params.dateTo}T23:59:59.999Z`).getTime() : null;

    const filtered = this.db.leads.filter((lead) => {
      if (params.productId && params.productId !== 'ALL' && lead.productId !== params.productId) {
        return false;
      }
      if (params.classification && params.classification !== 'ALL' && lead.currentClassification !== params.classification) {
        return false;
      }
      if (params.commercialStatus && params.commercialStatus !== 'ALL' && lead.commercialStatus !== params.commercialStatus) {
        return false;
      }
      if (fromTime !== null && Number.isFinite(fromTime) && new Date(lead.createdAt).getTime() < fromTime) {
        return false;
      }
      if (toTime !== null && Number.isFinite(toTime) && new Date(lead.createdAt).getTime() > toTime) {
        return false;
      }
      if (search) {
        const hay = [
          lead.shortCode,
          lead.id,
          lead.fullName,
          lead.email,
          lead.phone,
          lead.phoneNormalized,
          lead.productNameSnapshot,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const total = filtered.length;
    const start = (page - 1) * pageSize;
    return {
      items: filtered.slice(start, start + pageSize),
      total,
      page,
      pageSize,
    };
  }

  getAllFilteredLeadsForExport(params: LeadFilterParams): Array<Lead & { answers: LeadAnswer[] }> {
    const result = this.filterLeads({ ...params, page: 1, pageSize: 100_000 });
    return result.items.map((lead) => ({
      ...lead,
      answers: this.db.lead_answers.filter((a) => a.leadId === lead.id),
    }));
  }

  getLeadDetail(leadId: string): LeadDetailDTO | null {
    const lead = this.db.leads.find((l) => l.id === leadId);
    if (!lead) return null;
    const answers = this.db.lead_answers.filter((a) => a.leadId === lead.id);
    const statusHistory = this.db.lead_status_history
      .filter((h) => h.leadId === lead.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const notes = this.db.lead_notes
      .filter((n) => n.leadId === lead.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const questionnaireVersion = this.getVersionById(lead.questionnaireVersionId);

    return {
      ...lead,
      answers,
      statusHistory,
      notes,
      questionnaireVersion,
    };
  }

  async updateLead(
    leadId: string,
    patch: {
      currentClassification?: string;
      commercialStatus?: CommercialStatus;
      nextAction?: string | null;
      nextActionDate?: string | null;
      reasonNote?: string | null;
    },
    adminEmail: string,
  ): Promise<LeadDetailDTO | null> {
    const lead = this.db.leads.find((l) => l.id === leadId);
    if (!lead) return null;
    const now = new Date().toISOString();
    let changed = false;

    if (patch.currentClassification !== undefined && patch.currentClassification !== lead.currentClassification) {
      this.db.lead_status_history.push({
        id: crypto.randomUUID(),
        leadId: lead.id,
        field: 'classification',
        previousValue: lead.currentClassification,
        newValue: patch.currentClassification,
        note: patch.reasonNote?.trim() || 'Classificação alterada manualmente pelo administrador.',
        changedBy: adminEmail,
        createdAt: now,
      });
      lead.currentClassification = patch.currentClassification;
      changed = true;
    }

    if (patch.commercialStatus !== undefined && patch.commercialStatus !== lead.commercialStatus) {
      this.db.lead_status_history.push({
        id: crypto.randomUUID(),
        leadId: lead.id,
        field: 'commercial_status',
        previousValue: lead.commercialStatus,
        newValue: patch.commercialStatus,
        note: patch.reasonNote?.trim() || null,
        changedBy: adminEmail,
        createdAt: now,
      });
      lead.commercialStatus = patch.commercialStatus;
      changed = true;
    }

    if (patch.nextAction !== undefined || patch.nextActionDate !== undefined) {
      const prevDesc = `${lead.nextAction || '—'}${lead.nextActionDate ? ` (${lead.nextActionDate})` : ''}`;
      const nextAct = patch.nextAction !== undefined ? (patch.nextAction?.trim() || null) : lead.nextAction;
      const nextDate = patch.nextActionDate !== undefined ? (patch.nextActionDate?.trim() || null) : lead.nextActionDate;
      const newDesc = `${nextAct || '—'}${nextDate ? ` (${nextDate})` : ''}`;
      if (prevDesc !== newDesc) {
        lead.nextAction = nextAct;
        lead.nextActionDate = nextDate;
        this.db.lead_status_history.push({
          id: crypto.randomUUID(),
          leadId: lead.id,
          field: 'next_action',
          previousValue: prevDesc,
          newValue: newDesc,
          note: null,
          changedBy: adminEmail,
          createdAt: now,
        });
        changed = true;
      }
    }

    if (changed) {
      lead.updatedAt = now;
      await this.save();
    }
    return this.getLeadDetail(lead.id);
  }

  async addLeadNote(leadId: string, content: string, adminEmail: string): Promise<LeadNote | null> {
    const lead = this.db.leads.find((l) => l.id === leadId);
    if (!lead) return null;
    const now = new Date().toISOString();
    const note: LeadNote = {
      id: crypto.randomUUID(),
      leadId,
      content: content.trim(),
      createdBy: adminEmail,
      createdAt: now,
    };
    this.db.lead_notes.unshift(note);
    lead.updatedAt = now;
    await this.save();
    return note;
  }

  getDashboardMetrics(filters: { productId?: string; classification?: string; commercialStatus?: string; dateFrom?: string; dateTo?: string }): DashboardMetrics {
    const { items: filteredLeads } = this.filterLeads({
      ...filters,
      page: 1,
      pageSize: 100_000,
    });

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const d7 = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    const d30 = now.getTime() - 30 * 24 * 60 * 60 * 1000;

    let hotLeads = 0;
    let warmLeads = 0;
    let coldLeads = 0;
    let unclassifiedLeads = 0;
    let todayLeads = 0;
    let last7DaysLeads = 0;
    let last30DaysLeads = 0;
    let purchasedLeads = 0;
    let negotiationLeads = 0;
    let pendingLeads = 0;

    const statusCounts = new Map<string, number>();
    const classificationCounts = new Map<string, number>();

    for (const l of filteredLeads) {
      if (l.currentClassification === 'QUENTE') hotLeads++;
      else if (l.currentClassification === 'MORNO') warmLeads++;
      else if (l.currentClassification === 'FRIO') coldLeads++;
      else unclassifiedLeads++;

      classificationCounts.set(
        l.currentClassification,
        (classificationCounts.get(l.currentClassification) || 0) + 1,
      );

      statusCounts.set(l.commercialStatus, (statusCounts.get(l.commercialStatus) || 0) + 1);

      const createdDate = l.createdAt.slice(0, 10);
      const createdMs = new Date(l.createdAt).getTime();
      if (createdDate === todayStr) todayLeads++;
      if (createdMs >= d7) last7DaysLeads++;
      if (createdMs >= d30) last30DaysLeads++;

      if (l.commercialStatus === 'Já comprou') purchasedLeads++;
      if (l.commercialStatus === 'Em negociação') negotiationLeads++;
      if (l.commercialStatus === 'Pendente') pendingLeads++;
    }

    const byProductMap = new Map<string, { productId: string; productName: string; total: number; hot: number; warm: number; cold: number }>();
    for (const prod of this.db.products.filter((p) => !p.isDeleted)) {
      byProductMap.set(prod.id, { productId: prod.id, productName: prod.name, total: 0, hot: 0, warm: 0, cold: 0 });
    }
    for (const l of filteredLeads) {
      const existing = byProductMap.get(l.productId) ?? {
        productId: l.productId,
        productName: l.productNameSnapshot,
        total: 0,
        hot: 0,
        warm: 0,
        cold: 0,
      };
      existing.total += 1;
      if (l.currentClassification === 'QUENTE') existing.hot += 1;
      else if (l.currentClassification === 'MORNO') existing.warm += 1;
      else if (l.currentClassification === 'FRIO') existing.cold += 1;
      byProductMap.set(l.productId, existing);
    }

    // 14-day timeline
    const timeline: DashboardMetrics['timeline'] = [];
    for (let i = 13; i >= 0; i--) {
      const dt = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const dateStr = dt.toISOString().slice(0, 10);
      const label = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const dayLeads = filteredLeads.filter((l) => l.createdAt.slice(0, 10) === dateStr);
      timeline.push({
        date: dateStr,
        label,
        total: dayLeads.length,
        hot: dayLeads.filter((l) => l.currentClassification === 'QUENTE').length,
        warm: dayLeads.filter((l) => l.currentClassification === 'MORNO').length,
        cold: dayLeads.filter((l) => l.currentClassification === 'FRIO').length,
      });
    }

    const palette: Record<string, string> = {
      QUENTE: '#DC2626',
      MORNO: '#D97706',
      FRIO: '#0284C7',
      'POR CLASSIFICAR': '#64748B',
    };

    const byClassification = Array.from(classificationCounts.entries()).map(([name, value]) => ({
      name,
      value,
      color: palette[name] || '#2563EB',
    }));

    const byStatus = Array.from(statusCounts.entries())
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count);

    return {
      totalLeads: filteredLeads.length,
      hotLeads,
      warmLeads,
      coldLeads,
      unclassifiedLeads,
      todayLeads,
      last7DaysLeads,
      last30DaysLeads,
      purchasedLeads,
      negotiationLeads,
      pendingLeads,
      byProduct: Array.from(byProductMap.values()).sort((a, b) => b.total - a.total),
      byClassification,
      byStatus,
      timeline,
    };
  }
}

export const store = new LeadProStore();
