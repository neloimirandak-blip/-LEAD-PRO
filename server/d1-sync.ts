import type {
  AdminActivityLog,
  AdminUser,
  CommercialStatus,
  Lead,
  LeadAnswer,
  LeadNote,
  LeadStatusHistory,
  Product,
  QualificationRule,
  Question,
  QuestionOption,
  QuestionnaireVersion,
} from '../shared/types.ts';
import type { CloudflareD1Client, D1Param } from './cloudflare-d1.ts';

export interface SerializableDatabase {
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
  sessions: Array<{
    tokenHash: string;
    adminId: string;
    adminEmail: string;
    adminName: string;
    expiresAt: string;
    createdAt: string;
  }>;
  password_reset_tokens: Array<{
    tokenHash: string;
    adminId: string;
    expiresAt: string;
    used: boolean;
    createdAt: string;
  }>;
  idempotency_keys: Record<string, { leadId: string; createdAt: string }>;
}

const bool = (v: unknown) => v === 1 || v === true || v === '1';

export async function loadDatabaseFromD1(d1: CloudflareD1Client): Promise<SerializableDatabase | null> {
  const metaRows = await d1.query<{ key: string; value: string }>(
    'SELECT key, value FROM meta_state',
  );
  const productRows = await d1.query<Record<string, unknown>>(
    'SELECT * FROM products ORDER BY created_at DESC',
  );
  if (productRows.length === 0) {
    return null;
  }

  const seqMeta = metaRows.find((m) => m.key === 'leadSequence');
  const leadSequence = seqMeta ? Number(seqMeta.value) || 0 : 0;

  const [
    adminRows,
    questionRows,
    optionRows,
    ruleRows,
    versionRows,
    leadRows,
    answerRows,
    historyRows,
    noteRows,
    logRows,
    sessionRows,
    resetRows,
    idemRows,
  ] = await Promise.all([
    d1.query<Record<string, unknown>>('SELECT * FROM admin_users'),
    d1.query<Record<string, unknown>>('SELECT * FROM questions ORDER BY order_index ASC'),
    d1.query<Record<string, unknown>>('SELECT * FROM question_options ORDER BY order_index ASC'),
    d1.query<Record<string, unknown>>('SELECT * FROM qualification_rules ORDER BY priority ASC'),
    d1.query<Record<string, unknown>>('SELECT * FROM questionnaire_versions'),
    d1.query<Record<string, unknown>>('SELECT * FROM leads ORDER BY created_at DESC'),
    d1.query<Record<string, unknown>>('SELECT * FROM lead_answers'),
    d1.query<Record<string, unknown>>('SELECT * FROM lead_status_history ORDER BY created_at DESC'),
    d1.query<Record<string, unknown>>('SELECT * FROM lead_notes ORDER BY created_at DESC'),
    d1.query<Record<string, unknown>>('SELECT * FROM admin_activity_logs ORDER BY created_at DESC LIMIT 500'),
    d1.query<Record<string, unknown>>('SELECT * FROM sessions'),
    d1.query<Record<string, unknown>>('SELECT * FROM password_reset_tokens'),
    d1.query<Record<string, unknown>>('SELECT * FROM idempotency_keys'),
  ]);

  const idempotency_keys: Record<string, { leadId: string; createdAt: string }> = {};
  for (const r of idemRows) {
    idempotency_keys[String(r.key)] = {
      leadId: String(r.lead_id),
      createdAt: String(r.created_at),
    };
  }

  return {
    leadSequence,
    admin_users: adminRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      email: String(r.email),
      passwordHash: String(r.password_hash),
      passwordSalt: String(r.password_salt),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
    })),
    products: productRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      slug: String(r.slug),
      description: String(r.description || ''),
      imageUrl: r.image_url ? String(r.image_url) : null,
      category: String(r.category || 'Geral'),
      salesUrl: String(r.sales_url || ''),
      isActive: bool(r.is_active),
      isDefault: bool(r.is_default),
      isDeleted: bool(r.is_deleted),
      activeVersionId: r.active_version_id ? String(r.active_version_id) : null,
      useGlobalQuestions: bool(r.use_global_questions),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
    questions: questionRows.map((r) => ({
      id: String(r.id),
      productId: r.product_id ? String(r.product_id) : null,
      prompt: String(r.prompt),
      type: String(r.type) as Question['type'],
      orderIndex: Number(r.order_index),
      isActive: bool(r.is_active),
      isRequired: bool(r.is_required),
      scaleMin: Number(r.scale_min ?? 0),
      scaleMax: Number(r.scale_max ?? 10),
      roleKey: r.role_key ? (String(r.role_key) as Question['roleKey']) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
    question_options: optionRows.map((r) => ({
      id: String(r.id),
      questionId: String(r.question_id),
      label: String(r.label),
      value: String(r.value),
      orderIndex: Number(r.order_index),
    })),
    qualification_rules: ruleRows.map((r) => ({
      id: String(r.id),
      productId: r.product_id ? String(r.product_id) : null,
      categoryName: String(r.category_name),
      description: String(r.description || ''),
      priority: Number(r.priority),
      isActive: bool(r.is_active),
      color: String(r.color || 'slate') as QualificationRule['color'],
      q1Mode: String(r.q1_mode || 'ANY') as QualificationRule['q1Mode'],
      q2Mode: String(r.q2_mode || 'ANY') as QualificationRule['q2Mode'],
      comboMode: String(r.combo_mode || 'exact') as QualificationRule['comboMode'],
      scoreMin: Number(r.score_min ?? 0),
      scoreMax: Number(r.score_max ?? 10),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
    questionnaire_versions: versionRows.map((r) => ({
      id: String(r.id),
      productId: r.product_id ? String(r.product_id) : null,
      versionNumber: Number(r.version_number),
      questions: JSON.parse(String(r.questions_json || '[]')),
      rules: JSON.parse(String(r.rules_json || '[]')),
      createdAt: String(r.created_at),
      createdBy: r.created_by ? String(r.created_by) : null,
    })),
    leads: leadRows.map((r) => ({
      id: String(r.id),
      shortCode: String(r.short_code),
      productId: String(r.product_id),
      productNameSnapshot: String(r.product_name_snapshot),
      productSlugSnapshot: String(r.product_slug_snapshot),
      questionnaireVersionId: String(r.questionnaire_version_id),
      fullName: String(r.full_name),
      email: String(r.email),
      phone: String(r.phone),
      phoneNormalized: String(r.phone_normalized),
      score: r.score !== null && r.score !== undefined ? Number(r.score) : null,
      originalClassification: String(r.original_classification),
      currentClassification: String(r.current_classification),
      commercialStatus: String(r.commercial_status) as CommercialStatus,
      source: String(r.source || 'Directo'),
      utmSource: r.utm_source ? String(r.utm_source) : null,
      utmMedium: r.utm_medium ? String(r.utm_medium) : null,
      utmCampaign: r.utm_campaign ? String(r.utm_campaign) : null,
      nextAction: r.next_action ? String(r.next_action) : null,
      nextActionDate: r.next_action_date ? String(r.next_action_date) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
    lead_answers: answerRows.map((r) => ({
      id: String(r.id),
      leadId: String(r.lead_id),
      questionId: String(r.question_id),
      questionnaireVersionId: String(r.questionnaire_version_id),
      questionPromptSnapshot: String(r.question_prompt_snapshot),
      questionTypeSnapshot: String(r.question_type_snapshot) as Question['type'],
      answerValue: String(r.answer_value),
      answerLabel: String(r.answer_label),
      createdAt: String(r.created_at),
    })),
    lead_status_history: historyRows.map((r) => ({
      id: String(r.id),
      leadId: String(r.lead_id),
      field: String(r.field) as LeadStatusHistory['field'],
      previousValue: String(r.previous_value),
      newValue: String(r.new_value),
      note: r.note ? String(r.note) : null,
      changedBy: String(r.changed_by),
      createdAt: String(r.created_at),
    })),
    lead_notes: noteRows.map((r) => ({
      id: String(r.id),
      leadId: String(r.lead_id),
      content: String(r.content),
      createdBy: String(r.created_by),
      createdAt: String(r.created_at),
    })),
    admin_activity_logs: logRows.map((r) => ({
      id: String(r.id),
      adminId: r.admin_id ? String(r.admin_id) : null,
      adminEmail: String(r.admin_email),
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: r.entity_id ? String(r.entity_id) : null,
      details: String(r.details),
      ipAddress: String(r.ip_address),
      createdAt: String(r.created_at),
    })),
    sessions: sessionRows.map((r) => ({
      tokenHash: String(r.token_hash),
      adminId: String(r.admin_id),
      adminEmail: String(r.admin_email),
      adminName: String(r.admin_name),
      expiresAt: String(r.expires_at),
      createdAt: String(r.created_at),
    })),
    password_reset_tokens: resetRows.map((r) => ({
      tokenHash: String(r.token_hash),
      adminId: String(r.admin_id),
      expiresAt: String(r.expires_at),
      used: bool(r.used),
      createdAt: String(r.created_at),
    })),
    idempotency_keys,
  };
}

export async function syncDatabaseToD1(
  d1: CloudflareD1Client,
  data: SerializableDatabase,
): Promise<void> {
  const statements: Array<{ sql: string; params?: D1Param[] }> = [
    {
      sql: 'INSERT OR REPLACE INTO meta_state (key, value) VALUES (?, ?)',
      params: ['leadSequence', String(data.leadSequence)],
    },
    // Delete & rewrite mutable scoped config tables inside D1 to guarantee exact sync
    { sql: 'DELETE FROM question_options' },
    { sql: 'DELETE FROM questions' },
    { sql: 'DELETE FROM qualification_rules' },
    { sql: 'DELETE FROM sessions' },
    { sql: 'DELETE FROM password_reset_tokens' },
    { sql: 'DELETE FROM idempotency_keys' },
  ];

  for (const a of data.admin_users) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO admin_users (id, name, email, password_hash, password_salt, created_at, updated_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      params: [a.id, a.name, a.email, a.passwordHash, a.passwordSalt, a.createdAt, a.updatedAt, a.lastLoginAt],
    });
  }

  for (const p of data.products) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO products (id, name, slug, description, image_url, category, sales_url, is_active, is_default, is_deleted, active_version_id, use_global_questions, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      params: [
        p.id,
        p.name,
        p.slug,
        p.description,
        p.imageUrl,
        p.category,
        p.salesUrl,
        p.isActive,
        p.isDefault,
        p.isDeleted,
        p.activeVersionId,
        p.useGlobalQuestions,
        p.createdAt,
        p.updatedAt,
      ],
    });
  }

  for (const q of data.questions) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO questions (id, product_id, prompt, type, order_index, is_active, is_required, scale_min, scale_max, role_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      params: [
        q.id,
        q.productId,
        q.prompt,
        q.type,
        q.orderIndex,
        q.isActive,
        q.isRequired,
        q.scaleMin,
        q.scaleMax,
        q.roleKey ?? null,
        q.createdAt,
        q.updatedAt,
      ],
    });
  }

  for (const o of data.question_options) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO question_options (id, question_id, label, value, order_index) VALUES (?, ?, ?, ?, ?)',
      params: [o.id, o.questionId, o.label, o.value, o.orderIndex],
    });
  }

  for (const r of data.qualification_rules) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO qualification_rules (id, product_id, category_name, description, priority, is_active, color, q1_mode, q2_mode, combo_mode, score_min, score_max, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      params: [
        r.id,
        r.productId,
        r.categoryName,
        r.description,
        r.priority,
        r.isActive,
        r.color,
        r.q1Mode,
        r.q2Mode,
        r.comboMode,
        r.scoreMin,
        r.scoreMax,
        r.createdAt,
        r.updatedAt,
      ],
    });
  }

  for (const v of data.questionnaire_versions) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO questionnaire_versions (id, product_id, version_number, questions_json, rules_json, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [v.id, v.productId, v.versionNumber, JSON.stringify(v.questions), JSON.stringify(v.rules), v.createdAt, v.createdBy],
    });
  }

  for (const l of data.leads) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO leads (id, short_code, product_id, product_name_snapshot, product_slug_snapshot, questionnaire_version_id, full_name, email, phone, phone_normalized, score, original_classification, current_classification, commercial_status, source, utm_source, utm_medium, utm_campaign, next_action, next_action_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      params: [
        l.id,
        l.shortCode,
        l.productId,
        l.productNameSnapshot,
        l.productSlugSnapshot,
        l.questionnaireVersionId,
        l.fullName,
        l.email,
        l.phone,
        l.phoneNormalized,
        l.score,
        l.originalClassification,
        l.currentClassification,
        l.commercialStatus,
        l.source,
        l.utmSource,
        l.utmMedium,
        l.utmCampaign,
        l.nextAction,
        l.nextActionDate,
        l.createdAt,
        l.updatedAt,
      ],
    });
  }

  for (const ans of data.lead_answers) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO lead_answers (id, lead_id, question_id, questionnaire_version_id, question_prompt_snapshot, question_type_snapshot, answer_value, answer_label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      params: [
        ans.id,
        ans.leadId,
        ans.questionId,
        ans.questionnaireVersionId,
        ans.questionPromptSnapshot,
        ans.questionTypeSnapshot,
        ans.answerValue,
        ans.answerLabel,
        ans.createdAt,
      ],
    });
  }

  for (const h of data.lead_status_history) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO lead_status_history (id, lead_id, field, previous_value, new_value, note, changed_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      params: [h.id, h.leadId, h.field, h.previousValue, h.newValue, h.note, h.changedBy, h.createdAt],
    });
  }

  for (const n of data.lead_notes) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO lead_notes (id, lead_id, content, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
      params: [n.id, n.leadId, n.content, n.createdBy, n.createdAt],
    });
  }

  for (const log of data.admin_activity_logs.slice(0, 200)) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO admin_activity_logs (id, admin_id, admin_email, action, entity_type, entity_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      params: [
        log.id,
        log.adminId,
        log.adminEmail,
        log.action,
        log.entityType,
        log.entityId,
        log.details,
        log.ipAddress,
        log.createdAt,
      ],
    });
  }

  for (const s of data.sessions) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO sessions (token_hash, admin_id, admin_email, admin_name, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      params: [s.tokenHash, s.adminId, s.adminEmail, s.adminName, s.expiresAt, s.createdAt],
    });
  }

  for (const rt of data.password_reset_tokens) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO password_reset_tokens (token_hash, admin_id, expires_at, used, created_at) VALUES (?, ?, ?, ?, ?)',
      params: [rt.tokenHash, rt.adminId, rt.expiresAt, rt.used, rt.createdAt],
    });
  }

  for (const [key, val] of Object.entries(data.idempotency_keys)) {
    statements.push({
      sql: 'INSERT OR REPLACE INTO idempotency_keys (key, lead_id, created_at) VALUES (?, ?, ?)',
      params: [key, val.leadId, val.createdAt],
    });
  }

  await d1.executeBatch(statements);
}
