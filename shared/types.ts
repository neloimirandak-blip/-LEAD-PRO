export type QuestionType = 'yes_no' | 'scale' | 'multiple_choice' | 'short_text' | 'long_text';

export type QualificationCategory = string; // 'QUENTE' | 'MORNO' | 'FRIO' | 'POR CLASSIFICAR' | custom

export const DEFAULT_CLASSIFICATIONS = [
  'QUENTE',
  'MORNO',
  'FRIO',
  'POR CLASSIFICAR',
] as const;

export const COMMERCIAL_STATUSES = [
  'Novo lead',
  'Contactado',
  'Em negociação',
  'Em follow-up',
  'Apresentou objeção',
  'Em análise',
  'Pendente',
  'Já comprou',
  'Não comprou',
  'Perdido',
] as const;

export type CommercialStatus = (typeof COMMERCIAL_STATUSES)[number];

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  description: string;
  imageUrl: string | null;
  category: string;
  salesUrl: string;
  isActive: boolean;
  isDefault: boolean;
  isDeleted: boolean;
  activeVersionId: string | null;
  useGlobalQuestions: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionOption {
  id: string;
  questionId: string;
  label: string;
  value: string;
  orderIndex: number;
}

export interface Question {
  id: string;
  productId: string | null; // null = global question
  prompt: string;
  type: QuestionType;
  orderIndex: number;
  isActive: boolean;
  isRequired: boolean;
  scaleMin: number;
  scaleMax: number;
  roleKey?: 'q1_priority' | 'q2_invest' | 'q3_score' | null;
  createdAt: string;
  updatedAt: string;
}

export interface RuleYesNoCondition {
  mode: 'both_yes' | 'both_no' | 'one_yes' | 'exact' | 'any';
  q1?: 'SIM' | 'NAO' | 'ANY';
  q2?: 'SIM' | 'NAO' | 'ANY';
}

export interface QualificationRule {
  id: string;
  productId: string | null; // null = global rule
  categoryName: string; // e.g., 'QUENTE', 'MORNO', 'FRIO', custom
  description: string;
  priority: number; // lower evaluates first if valid, conflict validator catches overlaps
  isActive: boolean;
  color: 'crimson' | 'amber' | 'blue' | 'slate' | 'emerald' | 'violet';
  q1Mode: 'SIM' | 'NAO' | 'ANY';
  q2Mode: 'SIM' | 'NAO' | 'ANY';
  comboMode: 'exact' | 'one_yes' | 'both_yes' | 'both_no' | 'any';
  scoreMin: number;
  scoreMax: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionnaireQuestionSnapshot {
  id: string;
  prompt: string;
  type: QuestionType;
  orderIndex: number;
  isRequired: boolean;
  scaleMin: number;
  scaleMax: number;
  roleKey?: 'q1_priority' | 'q2_invest' | 'q3_score' | null;
  options: Array<{ id: string; label: string; value: string; orderIndex: number }>;
}

export interface QuestionnaireVersion {
  id: string;
  productId: string | null;
  versionNumber: number;
  questions: QuestionnaireQuestionSnapshot[];
  rules: QualificationRule[];
  createdAt: string;
  createdBy: string | null;
}

export interface Lead {
  id: string;
  shortCode: string; // e.g. LP-0001
  productId: string;
  productNameSnapshot: string;
  productSlugSnapshot: string;
  questionnaireVersionId: string;
  fullName: string;
  email: string;
  phone: string;
  phoneNormalized: string;
  score: number | null;
  originalClassification: string;
  currentClassification: string;
  commercialStatus: CommercialStatus;
  source: string;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  nextAction: string | null;
  nextActionDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeadAnswer {
  id: string;
  leadId: string;
  questionId: string;
  questionnaireVersionId: string;
  questionPromptSnapshot: string;
  questionTypeSnapshot: QuestionType;
  answerValue: string;
  answerLabel: string;
  createdAt: string;
}

export interface LeadStatusHistory {
  id: string;
  leadId: string;
  field: 'classification' | 'commercial_status' | 'next_action';
  previousValue: string;
  newValue: string;
  note: string | null;
  changedBy: string;
  createdAt: string;
}

export interface LeadNote {
  id: string;
  leadId: string;
  content: string;
  createdBy: string;
  createdAt: string;
}

export interface AdminActivityLog {
  id: string;
  adminId: string | null;
  adminEmail: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: string;
  ipAddress: string;
  createdAt: string;
}

export interface RuleConflict {
  combination: { q1: 'SIM' | 'NAO'; q2: 'SIM' | 'NAO'; score: number };
  matchedCategories: string[];
  ruleIds: string[];
}

export interface RuleConsistencyReport {
  isValid: boolean;
  conflicts: RuleConflict[];
  uncoveredCount: number;
  uncoveredSamples: Array<{ q1: 'SIM' | 'NAO'; q2: 'SIM' | 'NAO'; score: number }>;
  totalCombinations: number;
  coveredCount: number;
}

export interface ProductWithStats extends Product {
  totalLeads: number;
  hotLeads: number;
  warmLeads: number;
  coldLeads: number;
  unclassifiedLeads: number;
  purchasedLeads: number;
  questionsCount: number;
  versionNumber: number;
}

export interface LeadDetailDTO extends Lead {
  answers: LeadAnswer[];
  statusHistory: LeadStatusHistory[];
  notes: LeadNote[];
  questionnaireVersion: QuestionnaireVersion | null;
}

export interface DashboardMetrics {
  totalLeads: number;
  hotLeads: number;
  warmLeads: number;
  coldLeads: number;
  unclassifiedLeads: number;
  todayLeads: number;
  last7DaysLeads: number;
  last30DaysLeads: number;
  purchasedLeads: number;
  negotiationLeads: number;
  pendingLeads: number;
  byProduct: Array<{ productId: string; productName: string; total: number; hot: number; warm: number; cold: number }>;
  byClassification: Array<{ name: string; value: number; color: string }>;
  byStatus: Array<{ status: string; count: number }>;
  timeline: Array<{ date: string; label: string; total: number; hot: number; warm: number; cold: number }>;
}

export interface PublicCampaignPayload {
  product: {
    id: string;
    name: string;
    slug: string;
    description: string;
    imageUrl: string | null;
    category: string;
  };
  versionId: string;
  versionNumber: number;
  questions: QuestionnaireQuestionSnapshot[];
}

export interface LeadFilterParams {
  search?: string;
  productId?: string;
  classification?: string;
  commercialStatus?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizePhone(raw: string): string {
  return raw.replace(/[\s().-]/g, '');
}

/**
 * Validates Angolan (+244 / 9XXXXXXXX / 2XXXXXXXX) and international phone numbers (E.164 style, 8 to 15 digits).
 */
export function isValidPhone(raw: string): boolean {
  const cleaned = normalizePhone(raw.trim());
  if (!cleaned) return false;
  // Optional leading + followed by digits
  if (!/^\+?\d{8,15}$/.test(cleaned)) return false;

  const digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  // Specific Angolan checks if starts with 244
  if (digits.startsWith('244')) {
    // Angola mobile/landline: +244 + 9 digits (total 12 digits)
    return digits.length === 12 && /^[29]\d{8}$/.test(digits.slice(3));
  }
  // Local Angola number without country code (9 digits starting with 9 or 2)
  if (digits.length === 9 && /^[29]\d{8}$/.test(digits)) {
    return true;
  }
  // General international number (with + or 00 or 9-15 digits)
  return digits.length >= 8 && digits.length <= 15;
}

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}
