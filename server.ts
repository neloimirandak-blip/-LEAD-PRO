import dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  COMMERCIAL_STATUSES,
  EMAIL_REGEX,
  isSafeHttpUrl,
  isValidPhone,
  normalizePhone,
  type CommercialStatus,
  type PublicCampaignPayload,
  type QualificationRule,
} from './shared/types.ts';
import { evaluateLeadQualification, validateRulesConsistency } from './server/qualification.ts';
import {
  createRateLimiter,
  generateSessionToken,
  getClientIp,
  isValidRedirectUrl,
  sanitizeText,
} from './server/security.ts';
import { generateLeadsCsv, generateLeadsExcel } from './server/exports.ts';
import { store } from './server/store.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AuthedRequest extends Request {
  admin?: {
    id: string;
    email: string;
    name: string;
    token: string;
  };
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Security headers (preserve iframe embedding compatibility)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  keyPrefix: 'auth',
  message: 'Demasiadas tentativas. Por favor aguarde alguns minutos antes de tentar novamente.',
});

const leadSubmitLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 25,
  keyPrefix: 'lead',
  message: 'Muitas submissões num curto espaço de tempo. Por favor aguarde alguns instantes.',
});

const exportLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 20,
  keyPrefix: 'export',
  message: 'Limite de exportações atingido temporariamente. Tente novamente em instantes.',
});

async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sessão inválida ou expirada. Inicie sessão novamente.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de autenticação em falta.' });
    return;
  }
  const session = store.getSession(token);
  if (!session) {
    res.status(401).json({ error: 'Sessão expirada. Inicie sessão novamente.' });
    return;
  }
  req.admin = {
    id: session.adminId,
    email: session.adminEmail,
    name: session.adminName,
    token,
  };
  next();
}

// ==========================================
// PUBLIC LEAD CAPTURE API
// ==========================================

app.get('/api/public/campaign', (_req, res) => {
  const product = store.getDefaultProduct();
  if (!product) {
    res.status(404).json({ error: 'Nenhuma campanha activa disponível de momento.' });
    return;
  }
  const version = store.getActiveVersionForProduct(product);
  const payload: PublicCampaignPayload = {
    product: {
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      imageUrl: product.imageUrl,
      category: product.category,
    },
    versionId: version.id,
    versionNumber: version.versionNumber,
    questions: version.questions,
  };
  res.json(payload);
});

app.get('/api/public/campaign/:slug', (req, res) => {
  const slug = sanitizeText(req.params.slug, 80).toLowerCase();
  const product = store.getProductBySlug(slug);
  if (!product) {
    res.status(404).json({ error: 'Campanha não encontrada.' });
    return;
  }
  if (!product.isActive) {
    res.status(410).json({ error: 'Esta campanha encontra-se temporariamente inactiva.' });
    return;
  }
  const version = store.getActiveVersionForProduct(product);
  const payload: PublicCampaignPayload = {
    product: {
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      imageUrl: product.imageUrl,
      category: product.category,
    },
    versionId: version.id,
    versionNumber: version.versionNumber,
    questions: version.questions,
  };
  res.json(payload);
});

const submitLeadSchema = z.object({
  productSlug: z.string().min(1).max(100),
  versionId: z.string().min(1).max(120),
  fullName: z.string().min(2).max(140),
  email: z.string().min(5).max(180),
  phone: z.string().min(8).max(32),
  answers: z.record(z.string(), z.string().max(2000)),
  idempotencyKey: z.string().max(120).optional(),
  website: z.string().max(200).optional(), // honeypot
  startedAt: z.number().optional(), // anti-bot timing check
  source: z.string().max(120).optional(),
  utmSource: z.string().max(120).optional(),
  utmMedium: z.string().max(120).optional(),
  utmCampaign: z.string().max(120).optional(),
});

app.post('/api/public/leads', leadSubmitLimiter, async (req, res) => {
  try {
    const parsed = submitLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Por favor verifique os dados preenchidos e tente novamente.' });
      return;
    }

    const input = parsed.data;

    // Anti-spam honeypot check
    if (input.website && input.website.trim().length > 0) {
      res.status(400).json({ error: 'Submissão rejeitada pela validação de segurança.' });
      return;
    }

    // Anti-bot minimum fill time (1.2 seconds)
    if (typeof input.startedAt === 'number' && Date.now() - input.startedAt < 1200) {
      res.status(400).json({ error: 'Submissão demasiado rápida. Por favor reveja as respostas e tente novamente.' });
      return;
    }

    const fullName = sanitizeText(input.fullName, 140);
    const email = sanitizeText(input.email, 180).toLowerCase();
    const phone = sanitizeText(input.phone, 32);

    if (fullName.split(/\s+/).length < 2 || fullName.length < 4) {
      res.status(400).json({ error: 'Por favor indique o seu nome completo.' });
      return;
    }
    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Por favor indique um endereço de e-mail válido.' });
      return;
    }
    if (!isValidPhone(phone)) {
      res.status(400).json({
        error: 'Por favor indique um número de telefone angolano ou internacional válido (ex: +244 923 456 789).',
      });
      return;
    }

    // Idempotency protection against double clicks / retries
    if (input.idempotencyKey) {
      const existingByKey = store.findIdempotentLead(input.idempotencyKey);
      if (existingByKey) {
        const prod = store.getProductById(existingByKey.productId);
        const redirectUrl = prod && isValidRedirectUrl(prod.salesUrl) ? prod.salesUrl : null;
        res.status(200).json({
          confirmed: true,
          leadId: existingByKey.id,
          shortCode: existingByKey.shortCode,
          classification: existingByKey.currentClassification,
          redirectUrl,
          duplicate: true,
        });
        return;
      }
    }

    const product = store.getProductBySlug(input.productSlug.toLowerCase());
    if (!product || !product.isActive) {
      res.status(404).json({ error: 'Esta campanha não está disponível para novas inscrições.' });
      return;
    }

    const version = store.getVersionById(input.versionId) ?? store.getActiveVersionForProduct(product);
    if (version.productId !== null && version.productId !== product.id) {
      res.status(400).json({ error: 'A versão do questionário não corresponde à campanha seleccionada.' });
      return;
    }

    // Validate required questions and build immutable answer snapshots
    const answerSnapshots = [];
    const normalizedAnswersMap: Record<string, string> = {};

    for (const q of version.questions) {
      const rawVal = sanitizeText(input.answers[q.id] ?? '', 2000);
      if (q.isRequired && !rawVal) {
        res.status(400).json({ error: `Por favor responda à pergunta obrigatória: "${q.prompt}"` });
        return;
      }
      if (!rawVal) continue;

      let label = rawVal;
      if (q.type === 'yes_no') {
        const upper = rawVal.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (upper !== 'SIM' && upper !== 'NAO') {
          res.status(400).json({ error: `Resposta inválida para "${q.prompt}".` });
          return;
        }
        label = upper === 'SIM' ? 'SIM' : 'NÃO';
        normalizedAnswersMap[q.id] = upper;
      } else if (q.type === 'scale') {
        const num = Number(rawVal);
        if (!Number.isInteger(num) || num < q.scaleMin || num > q.scaleMax) {
          res.status(400).json({
            error: `Por favor escolha uma nota entre ${q.scaleMin} e ${q.scaleMax}.`,
          });
          return;
        }
        label = `${num} / ${q.scaleMax}`;
        normalizedAnswersMap[q.id] = String(num);
      } else if (q.type === 'multiple_choice') {
        const foundOpt = q.options.find((o) => o.value === rawVal || o.label === rawVal);
        if (!foundOpt && q.options.length > 0) {
          res.status(400).json({ error: `Opção inválida para "${q.prompt}".` });
          return;
        }
        label = foundOpt ? foundOpt.label : rawVal;
        normalizedAnswersMap[q.id] = foundOpt ? foundOpt.value : rawVal;
      } else {
        normalizedAnswersMap[q.id] = rawVal;
      }

      answerSnapshots.push({
        questionId: q.id,
        questionPromptSnapshot: q.prompt,
        questionTypeSnapshot: q.type,
        answerValue: normalizedAnswersMap[q.id],
        answerLabel: label,
      });
    }

    const phoneNormalized = normalizePhone(phone);

    // Duplicate lead protection (same product + email/phone in last 10 minutes)
    const recentDup = store.findRecentDuplicateLead(product.id, email, phoneNormalized, 10);
    if (recentDup) {
      const redirectUrl = isValidRedirectUrl(product.salesUrl) ? product.salesUrl : null;
      res.status(200).json({
        confirmed: true,
        leadId: recentDup.id,
        shortCode: recentDup.shortCode,
        classification: recentDup.currentClassification,
        redirectUrl,
        duplicate: true,
        message: 'Os seus dados já tinham sido registados com sucesso recentemente.',
      });
      return;
    }

    // Server-side automatic qualification using the exact questionnaire version rules
    const evaluation = evaluateLeadQualification(version.questions, version.rules, normalizedAnswersMap);

    const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer : '';
    const sourceLabel = sanitizeText(input.source || '', 120) || (input.utmSource ? sanitizeText(input.utmSource, 80) : refererHeader ? 'Link directo / Referência' : 'Directo');

    const lead = await store.createLeadWithAnswers({
      product,
      version,
      fullName,
      email,
      phone,
      phoneNormalized,
      score: evaluation.score,
      classification: evaluation.classification,
      source: sourceLabel,
      utmSource: input.utmSource ? sanitizeText(input.utmSource, 120) : null,
      utmMedium: input.utmMedium ? sanitizeText(input.utmMedium, 120) : null,
      utmCampaign: input.utmCampaign ? sanitizeText(input.utmCampaign, 120) : null,
      answers: answerSnapshots,
      idempotencyKey: input.idempotencyKey,
    });

    const redirectUrl = isValidRedirectUrl(product.salesUrl) ? product.salesUrl : null;

    res.status(201).json({
      confirmed: true,
      leadId: lead.id,
      shortCode: lead.shortCode,
      classification: lead.currentClassification,
      redirectUrl,
      duplicate: false,
    });
  } catch (err) {
    console.error('Error submitting public lead:', err);
    res.status(500).json({ error: 'Não foi possível gravar os seus dados neste momento. Por favor tente novamente.' });
  }
});

// ==========================================
// AUTHENTICATION API
// ==========================================

app.get('/api/auth/status', (_req, res) => {
  res.json(store.getAuthStatus());
});

const setupSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email().max(180),
  password: z.string().min(8).max(128),
});

app.post('/api/auth/setup', authLimiter, async (req, res) => {
  try {
    const parsed = setupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Indique nome, e-mail válido e palavra-passe com pelo menos 8 caracteres.' });
      return;
    }
    const admin = await store.setupFirstAdmin(parsed.data.name, parsed.data.email, parsed.data.password);
    const token = generateSessionToken();
    await store.createSession({ id: admin.id, name: admin.name, email: admin.email }, token);
    res.status(201).json({
      token,
      admin: { id: admin.id, name: admin.name, email: admin.email },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao configurar conta de administrador.';
    res.status(409).json({ error: message });
  }
});

const loginSchema = z.object({
  email: z.string().email().max(180),
  password: z.string().min(1).max(128),
});

app.post('/api/auth/login', authLimiter, async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Credenciais inválidas.' });
      return;
    }
    const admin = await store.authenticateAdmin(parsed.data.email, parsed.data.password);
    if (!admin) {
      store.addActivityLog(null, parsed.data.email.toLowerCase(), 'login_failed', 'auth', null, 'Tentativa de início de sessão falhada.', getClientIp(req));
      await store.save();
      res.status(401).json({ error: 'E-mail ou palavra-passe incorrectos.' });
      return;
    }
    const token = generateSessionToken();
    await store.createSession(admin, token);
    store.addActivityLog(admin.id, admin.email, 'login_success', 'auth', admin.id, 'Sessão iniciada com sucesso.', getClientIp(req));
    await store.save();
    res.json({ token, admin });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Erro interno ao autenticar.' });
  }
});

app.post('/api/auth/logout', requireAdmin, async (req: AuthedRequest, res) => {
  try {
    await store.deleteSession(req.admin!.token);
    store.addActivityLog(req.admin!.id, req.admin!.email, 'logout', 'auth', req.admin!.id, 'Sessão terminada.', getClientIp(req));
    await store.save();
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Erro ao terminar sessão.' });
  }
});

app.get('/api/auth/me', requireAdmin, (req: AuthedRequest, res) => {
  res.json({ admin: { id: req.admin!.id, name: req.admin!.name, email: req.admin!.email } });
});

app.post('/api/auth/change-password', requireAdmin, authLimiter, async (req: AuthedRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A nova palavra-passe deve ter pelo menos 8 caracteres.' });
    return;
  }
  try {
    const ok = await store.changeAdminPassword(req.admin!.id, parsed.data.currentPassword, parsed.data.newPassword);
    if (!ok) {
      res.status(400).json({ error: 'A palavra-passe actual está incorrecta.' });
      return;
    }
    store.addActivityLog(req.admin!.id, req.admin!.email, 'password_changed', 'auth', req.admin!.id, 'Palavra-passe do administrador actualizada.', getClientIp(req));
    await store.save();
    res.json({ ok: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao actualizar palavra-passe.';
    res.status(400).json({ error: message });
  }
});

app.post('/api/auth/request-reset', authLimiter, async (req, res) => {
  const schema = z.object({ email: z.string().email().max(180) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Indique um endereço de e-mail válido.' });
    return;
  }
  const token = await store.createPasswordResetToken(parsed.data.email);
  if (token) {
    // Logged only on the server; never returned to unauthenticated clients.
    console.info(`[Lead Pro] Código de recuperação gerado para ${parsed.data.email} (válido por 15 min): ${token}`);
    store.addActivityLog(null, parsed.data.email.toLowerCase(), 'password_reset_requested', 'auth', null, 'Pedido de recuperação de palavra-passe registado.', getClientIp(req));
    await store.save();
  }
  res.json({
    ok: true,
    message:
      'Se o e-mail corresponder à conta de administrador, foi gerado um código de recuperação nos registos seguros do servidor (válido por 15 minutos). Também pode definir ADMIN_PASSWORD nas variáveis de ambiente do servidor.',
  });
});

app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
  const schema = z.object({
    token: z.string().min(10).max(120),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Indique um código válido e uma nova palavra-passe (mínimo 8 caracteres).' });
    return;
  }
  const ok = await store.consumePasswordResetToken(parsed.data.token.trim(), parsed.data.newPassword);
  if (!ok) {
    res.status(400).json({ error: 'Código inválido ou expirado.' });
    return;
  }
  res.json({ ok: true, message: 'Palavra-passe redefinida com sucesso. Pode iniciar sessão.' });
});

// ==========================================
// ADMIN DASHBOARD, LEADS & EXPORT API
// ==========================================

app.get('/api/admin/dashboard', requireAdmin, (req, res) => {
  const metrics = store.getDashboardMetrics({
    productId: typeof req.query.productId === 'string' ? req.query.productId : undefined,
    classification: typeof req.query.classification === 'string' ? req.query.classification : undefined,
    commercialStatus: typeof req.query.commercialStatus === 'string' ? req.query.commercialStatus : undefined,
    dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
    dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
  });
  res.json(metrics);
});

app.get('/api/admin/leads', requireAdmin, (req, res) => {
  const result = store.filterLeads({
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    productId: typeof req.query.productId === 'string' ? req.query.productId : undefined,
    classification: typeof req.query.classification === 'string' ? req.query.classification : undefined,
    commercialStatus: typeof req.query.commercialStatus === 'string' ? req.query.commercialStatus : undefined,
    dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
    dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    page: Number(req.query.page) || 1,
    pageSize: Number(req.query.pageSize) || 25,
  });
  res.json(result);
});

app.get('/api/admin/leads/:id', requireAdmin, (req, res) => {
  const detail = store.getLeadDetail(req.params.id);
  if (!detail) {
    res.status(404).json({ error: 'Lead não encontrado.' });
    return;
  }
  res.json(detail);
});

const updateLeadSchema = z.object({
  currentClassification: z.string().min(1).max(60).optional(),
  commercialStatus: z.enum(COMMERCIAL_STATUSES).optional(),
  nextAction: z.string().max(240).nullable().optional(),
  nextActionDate: z.string().max(30).nullable().optional(),
  reasonNote: z.string().max(500).nullable().optional(),
});

app.patch('/api/admin/leads/:id', requireAdmin, async (req: AuthedRequest, res) => {
  const parsed = updateLeadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Dados de actualização inválidos.' });
    return;
  }
  const updated = await store.updateLead(
    req.params.id,
    {
      currentClassification: parsed.data.currentClassification
        ? sanitizeText(parsed.data.currentClassification, 60).toUpperCase()
        : undefined,
      commercialStatus: parsed.data.commercialStatus as CommercialStatus | undefined,
      nextAction: parsed.data.nextAction,
      nextActionDate: parsed.data.nextActionDate,
      reasonNote: parsed.data.reasonNote,
    },
    req.admin!.email,
  );
  if (!updated) {
    res.status(404).json({ error: 'Lead não encontrado.' });
    return;
  }
  store.addActivityLog(
    req.admin!.id,
    req.admin!.email,
    'lead_updated',
    'leads',
    updated.id,
    `Lead ${updated.shortCode} actualizado (classificação: ${updated.currentClassification}, estado: ${updated.commercialStatus}).`,
    getClientIp(req),
  );
  await store.save();
  res.json(updated);
});

app.post('/api/admin/leads/:id/notes', requireAdmin, async (req: AuthedRequest, res) => {
  const schema = z.object({ content: z.string().min(1).max(2000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Escreva uma observação antes de guardar.' });
    return;
  }
  const note = await store.addLeadNote(req.params.id, sanitizeText(parsed.data.content, 2000), req.admin!.email);
  if (!note) {
    res.status(404).json({ error: 'Lead não encontrado.' });
    return;
  }
  store.addActivityLog(req.admin!.id, req.admin!.email, 'lead_note_added', 'lead_notes', note.id, 'Observação adicionada à ficha do lead.', getClientIp(req));
  await store.save();
  res.status(201).json(note);
});

app.get('/api/admin/export', requireAdmin, exportLimiter, async (req: AuthedRequest, res) => {
  try {
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const rows = store.getAllFilteredLeadsForExport({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      productId: typeof req.query.productId === 'string' ? req.query.productId : undefined,
      classification: typeof req.query.classification === 'string' ? req.query.classification : undefined,
      commercialStatus: typeof req.query.commercialStatus === 'string' ? req.query.commercialStatus : undefined,
      dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
      dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    store.addActivityLog(
      req.admin!.id,
      req.admin!.email,
      'leads_exported',
      'leads',
      null,
      `Exportação ${format.toUpperCase()} gerada (${rows.length} leads).`,
      getClientIp(req),
    );
    await store.save();

    if (format === 'csv') {
      const csv = generateLeadsCsv(rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="lead-pro-leads-${dateStamp}.csv"`);
      res.send(csv);
      return;
    }

    const buffer = await generateLeadsExcel(rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="lead-pro-leads-${dateStamp}.xlsx"`);
    res.send(buffer);
  } catch (err) {
    console.error('Export failed:', err);
    res.status(500).json({ error: 'Falha ao gerar o ficheiro de exportação.' });
  }
});

// ==========================================
// ADMIN PRODUCTS API
// ==========================================

app.get('/api/admin/products', requireAdmin, (req, res) => {
  const includeDeleted = req.query.includeDeleted === 'true';
  res.json({ products: store.getProducts(includeDeleted) });
});

const productSchema = z.object({
  name: z.string().min(2).max(120),
  slug: z.string().max(80).optional(),
  description: z.string().max(500).default(''),
  imageUrl: z.string().max(500).nullable().optional(),
  category: z.string().max(80).default('Geral'),
  salesUrl: z.string().max(500).default(''),
  isActive: z.boolean().optional(),
  useGlobalQuestions: z.boolean().optional(),
});

app.post('/api/admin/products', requireAdmin, async (req: AuthedRequest, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Verifique os dados do produto.' });
    return;
  }
  const salesUrl = parsed.data.salesUrl.trim();
  if (salesUrl && !isSafeHttpUrl(salesUrl)) {
    res.status(400).json({ error: 'O link da página de vendas deve começar por http:// ou https://.' });
    return;
  }
  const imageUrl = parsed.data.imageUrl?.trim() || null;
  if (imageUrl && !imageUrl.startsWith('/') && !isSafeHttpUrl(imageUrl)) {
    res.status(400).json({ error: 'O endereço da imagem não é válido.' });
    return;
  }

  const created = await store.createProduct(
    {
      ...parsed.data,
      salesUrl,
      imageUrl,
    },
    req.admin!.email,
  );
  store.addActivityLog(req.admin!.id, req.admin!.email, 'product_created', 'products', created.id, `Produto criado: ${created.name} (/p/${created.slug}).`, getClientIp(req));
  await store.save();
  res.status(201).json(created);
});

app.patch('/api/admin/products/:id', requireAdmin, async (req: AuthedRequest, res) => {
  const patchSchema = productSchema.partial().extend({ isDefault: z.boolean().optional() });
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Dados de actualização inválidos.' });
    return;
  }
  if (parsed.data.salesUrl !== undefined && parsed.data.salesUrl.trim() && !isSafeHttpUrl(parsed.data.salesUrl.trim())) {
    res.status(400).json({ error: 'O link da página de vendas deve começar por http:// ou https://.' });
    return;
  }
  if (parsed.data.imageUrl && !parsed.data.imageUrl.startsWith('/') && !isSafeHttpUrl(parsed.data.imageUrl)) {
    res.status(400).json({ error: 'O endereço da imagem não é válido.' });
    return;
  }

  const updated = await store.updateProduct(req.params.id, parsed.data, req.admin!.email);
  if (!updated) {
    res.status(404).json({ error: 'Produto não encontrado.' });
    return;
  }
  store.addActivityLog(req.admin!.id, req.admin!.email, 'product_updated', 'products', updated.id, `Produto actualizado: ${updated.name}.`, getClientIp(req));
  await store.save();
  res.json(updated);
});

app.delete('/api/admin/products/:id', requireAdmin, async (req: AuthedRequest, res) => {
  const existing = store.getProductById(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Produto não encontrado.' });
    return;
  }
  await store.softDeleteProduct(req.params.id);
  store.addActivityLog(
    req.admin!.id,
    req.admin!.email,
    'product_deleted',
    'products',
    existing.id,
    `Produto eliminado logicamente (histórico de leads preservado): ${existing.name}.`,
    getClientIp(req),
  );
  await store.save();
  res.json({ ok: true });
});

// ==========================================
// ADMIN QUESTIONS BUILDER API
// ==========================================

app.get('/api/admin/questions', requireAdmin, (req, res) => {
  const productId = typeof req.query.productId === 'string' && req.query.productId !== 'GLOBAL' ? req.query.productId : null;
  const product = productId ? store.getProductById(productId) : null;
  if (productId && !product) {
    res.status(404).json({ error: 'Produto não encontrado.' });
    return;
  }
  const questions = store.getQuestions(productId);
  const usingGlobalFallback = Boolean(product && product.useGlobalQuestions);
  const globalQuestions = usingGlobalFallback ? store.getQuestions(null) : [];
  res.json({
    scope: productId ? productId : 'GLOBAL',
    usingGlobalQuestions: usingGlobalFallback,
    questions: questions.length > 0 || !usingGlobalFallback ? questions : globalQuestions,
  });
});

const questionItemSchema = z.object({
  id: z.string().optional(),
  prompt: z.string().min(3).max(400),
  type: z.enum(['yes_no', 'scale', 'multiple_choice', 'short_text', 'long_text']),
  orderIndex: z.number().int().min(0),
  isActive: z.boolean(),
  isRequired: z.boolean(),
  scaleMin: z.number().int().min(0).max(10).optional(),
  scaleMax: z.number().int().min(1).max(10).optional(),
  roleKey: z.enum(['q1_priority', 'q2_invest', 'q3_score']).nullable().optional(),
  options: z
    .array(
      z.object({
        id: z.string().optional(),
        label: z.string().min(1).max(120),
        value: z.string().max(120).optional(),
      }),
    )
    .optional(),
});

app.put('/api/admin/questions', requireAdmin, async (req: AuthedRequest, res) => {
  const schema = z.object({
    productId: z.string().nullable().optional(),
    useGlobalQuestions: z.boolean().optional(),
    questions: z.array(questionItemSchema).max(30),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Estrutura de perguntas inválida.' });
    return;
  }

  const productId = parsed.data.productId && parsed.data.productId !== 'GLOBAL' ? parsed.data.productId : null;

  if (productId && parsed.data.useGlobalQuestions === true) {
    const updated = await store.updateProduct(productId, { useGlobalQuestions: true }, req.admin!.email);
    store.addActivityLog(req.admin!.id, req.admin!.email, 'questions_scope_global', 'products', productId, 'Produto configurado para utilizar perguntas globais.', getClientIp(req));
    await store.save();
    res.json({ usingGlobalQuestions: true, product: updated, questions: store.getQuestions(null) });
    return;
  }

  const activeCount = parsed.data.questions.filter((q) => q.isActive).length;
  if (activeCount === 0) {
    res.status(400).json({ error: 'Pelo menos uma pergunta deve permanecer activa.' });
    return;
  }

  const result = await store.replaceQuestions(productId, parsed.data.questions, req.admin!.email);
  store.addActivityLog(
    req.admin!.id,
    req.admin!.email,
    'questions_updated',
    'questionnaire_versions',
    result.version.id,
    `Nova versão v${result.version.versionNumber} publicada (${productId ? 'produto específico' : 'global'}).`,
    getClientIp(req),
  );
  await store.save();
  res.json(result);
});

// ==========================================
// ADMIN QUALIFICATION RULES API
// ==========================================

app.get('/api/admin/rules', requireAdmin, (req, res) => {
  const productId = typeof req.query.productId === 'string' && req.query.productId !== 'GLOBAL' ? req.query.productId : null;
  const rules = store.getRules(productId);
  const report = validateRulesConsistency(rules);
  res.json({
    scope: productId || 'GLOBAL',
    rules,
    consistency: report,
  });
});

const ruleSchema = z.object({
  id: z.string().optional(),
  categoryName: z.string().min(2).max(50),
  description: z.string().max(300).default(''),
  priority: z.number().int().min(1).max(100),
  isActive: z.boolean(),
  color: z.enum(['crimson', 'amber', 'blue', 'slate', 'emerald', 'violet']).default('slate'),
  q1Mode: z.enum(['SIM', 'NAO', 'ANY']),
  q2Mode: z.enum(['SIM', 'NAO', 'ANY']),
  comboMode: z.enum(['exact', 'one_yes', 'both_yes', 'both_no', 'any']),
  scoreMin: z.number().int().min(0).max(10),
  scoreMax: z.number().int().min(0).max(10),
});

app.post('/api/admin/rules/validate', requireAdmin, (req, res) => {
  const schema = z.object({ rules: z.array(ruleSchema).max(30) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Formato de regras inválido.' });
    return;
  }
  const now = new Date().toISOString();
  const normalized: QualificationRule[] = parsed.data.rules.map((r, i) => ({
    ...r,
    id: r.id || `tmp-${i}`,
    productId: null,
    categoryName: r.categoryName.trim().toUpperCase(),
    createdAt: now,
    updatedAt: now,
  }));
  res.json(validateRulesConsistency(normalized));
});

app.put('/api/admin/rules', requireAdmin, async (req: AuthedRequest, res) => {
  const schema = z.object({
    productId: z.string().nullable().optional(),
    rules: z.array(ruleSchema).max(30),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Formato de regras inválido.' });
    return;
  }
  for (const r of parsed.data.rules) {
    if (r.scoreMin > r.scoreMax) {
      res.status(400).json({ error: `Intervalo de notas inválido na categoria "${r.categoryName}".` });
      return;
    }
  }

  const now = new Date().toISOString();
  const candidate: QualificationRule[] = parsed.data.rules.map((r, i) => ({
    ...r,
    id: r.id || `tmp-${i}`,
    productId: null,
    categoryName: r.categoryName.trim().toUpperCase(),
    createdAt: now,
    updatedAt: now,
  }));

  const report = validateRulesConsistency(candidate);
  if (!report.isValid) {
    res.status(409).json({
      error: 'Existem sobreposições nas regras que atribuiriam mais de uma categoria à mesma combinação. Ajuste os critérios antes de guardar.',
      consistency: report,
    });
    return;
  }

  const productId = parsed.data.productId && parsed.data.productId !== 'GLOBAL' ? parsed.data.productId : null;
  const saved = await store.replaceRules(productId, parsed.data.rules, req.admin!.email);
  store.addActivityLog(
    req.admin!.id,
    req.admin!.email,
    'rules_updated',
    'qualification_rules',
    saved.version.id,
    `Regras de qualificação actualizadas (Versão v${saved.version.versionNumber}, ${report.uncoveredCount} combinações em revisão manual).`,
    getClientIp(req),
  );
  await store.save();
  res.json({ ...saved, consistency: report });
});

app.get('/api/admin/activity-logs', requireAdmin, (req, res) => {
  const limit = Number(req.query.limit) || 100;
  res.json({ logs: store.getActivityLogs(limit) });
});

// ==========================================
// SERVER BOOTSTRAP & VITE / STATIC SERVING
// ==========================================

async function startServer() {
  await store.init();

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) return next();
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Lead Pro server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
