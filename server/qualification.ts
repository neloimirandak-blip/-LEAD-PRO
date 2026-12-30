import type {
  QualificationRule,
  QuestionnaireQuestionSnapshot,
  RuleConflict,
  RuleConsistencyReport,
} from '../shared/types.ts';

function normalizeYesNo(raw: string | undefined | null): 'SIM' | 'NAO' | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (cleaned === 'SIM' || cleaned === 'YES' || cleaned === 'TRUE' || cleaned === '1') return 'SIM';
  if (cleaned === 'NAO' || cleaned === 'NO' || cleaned === 'FALSE' || cleaned === '0') return 'NAO';
  return null;
}

export function ruleMatches(
  rule: QualificationRule,
  q1: 'SIM' | 'NAO' | null,
  q2: 'SIM' | 'NAO' | null,
  score: number | null,
): boolean {
  if (!rule.isActive) return false;

  // Score check
  if (score !== null) {
    if (score < rule.scoreMin || score > rule.scoreMax) return false;
  } else {
    // If rule constrains score tightly and score is missing, do not match
    if (rule.scoreMin > 0 || rule.scoreMax < 10) return false;
  }

  // Yes/No combo check
  if (rule.comboMode === 'any') return true;

  if (!q1 || !q2) {
    // Allow partial fallback only when comboMode is exact with ANY
    if (rule.comboMode === 'exact' && rule.q1Mode === 'ANY' && rule.q2Mode === 'ANY') return true;
    return false;
  }

  if (rule.comboMode === 'both_yes') return q1 === 'SIM' && q2 === 'SIM';
  if (rule.comboMode === 'both_no') return q1 === 'NAO' && q2 === 'NAO';
  if (rule.comboMode === 'one_yes') return (q1 === 'SIM' && q2 === 'NAO') || (q1 === 'NAO' && q2 === 'SIM');

  const q1Ok = rule.q1Mode === 'ANY' || rule.q1Mode === q1;
  const q2Ok = rule.q2Mode === 'ANY' || rule.q2Mode === q2;
  return q1Ok && q2Ok;
}

export function validateRulesConsistency(
  rules: QualificationRule[],
  scoreMin = 0,
  scoreMax = 10,
): RuleConsistencyReport {
  const activeRules = rules.filter((r) => r.isActive);
  const yesNoValues: Array<'SIM' | 'NAO'> = ['SIM', 'NAO'];
  const conflicts: RuleConflict[] = [];
  const uncoveredSamples: Array<{ q1: 'SIM' | 'NAO'; q2: 'SIM' | 'NAO'; score: number }> = [];

  let totalCombinations = 0;
  let coveredCount = 0;
  let uncoveredCount = 0;

  for (const q1 of yesNoValues) {
    for (const q2 of yesNoValues) {
      for (let score = scoreMin; score <= scoreMax; score++) {
        totalCombinations++;
        const matched = activeRules.filter((rule) => ruleMatches(rule, q1, q2, score));
        const uniqueCategories = Array.from(new Set(matched.map((r) => r.categoryName)));

        if (uniqueCategories.length === 0) {
          uncoveredCount++;
          if (uncoveredSamples.length < 18) {
            uncoveredSamples.push({ q1, q2, score });
          }
        } else {
          coveredCount++;
          if (uniqueCategories.length > 1) {
            conflicts.push({
              combination: { q1, q2, score },
              matchedCategories: uniqueCategories,
              ruleIds: matched.map((r) => r.id),
            });
          }
        }
      }
    }
  }

  return {
    isValid: conflicts.length === 0,
    conflicts,
    uncoveredCount,
    uncoveredSamples,
    totalCombinations,
    coveredCount,
  };
}

export function extractQualificationInputs(
  questions: QuestionnaireQuestionSnapshot[],
  answersMap: Record<string, string>,
): { q1: 'SIM' | 'NAO' | null; q2: 'SIM' | 'NAO' | null; score: number | null } {
  const sorted = [...questions].sort((a, b) => a.orderIndex - b.orderIndex);

  let q1Question = sorted.find((q) => q.roleKey === 'q1_priority');
  let q2Question = sorted.find((q) => q.roleKey === 'q2_invest');
  let scoreQuestion = sorted.find((q) => q.roleKey === 'q3_score');

  const yesNoQuestions = sorted.filter((q) => q.type === 'yes_no');
  if (!q1Question && yesNoQuestions.length >= 1) q1Question = yesNoQuestions[0];
  if (!q2Question && yesNoQuestions.length >= 2) q2Question = yesNoQuestions[1];
  if (!scoreQuestion) scoreQuestion = sorted.find((q) => q.type === 'scale');

  const q1 = q1Question ? normalizeYesNo(answersMap[q1Question.id]) : null;
  const q2 = q2Question ? normalizeYesNo(answersMap[q2Question.id]) : null;

  let score: number | null = null;
  if (scoreQuestion && answersMap[scoreQuestion.id] !== undefined && answersMap[scoreQuestion.id] !== '') {
    const parsed = Number(answersMap[scoreQuestion.id]);
    if (Number.isFinite(parsed)) {
      score = Math.round(parsed);
    }
  }

  return { q1, q2, score };
}

export function evaluateLeadQualification(
  questions: QuestionnaireQuestionSnapshot[],
  rules: QualificationRule[],
  answersMap: Record<string, string>,
): { classification: string; score: number | null; matchedRuleId: string | null } {
  const { q1, q2, score } = extractQualificationInputs(questions, answersMap);
  const activeRules = [...rules]
    .filter((r) => r.isActive)
    .sort((a, b) => a.priority - b.priority);

  const matched = activeRules.filter((rule) => ruleMatches(rule, q1, q2, score));
  if (matched.length === 0) {
    return {
      classification: 'POR CLASSIFICAR',
      score,
      matchedRuleId: null,
    };
  }

  // Always check distinct categories — if conflicting rules slipped past, flag as POR CLASSIFICAR for review
  const distinctCategories = new Set(matched.map((r) => r.categoryName));
  if (distinctCategories.size > 1) {
    return {
      classification: 'POR CLASSIFICAR',
      score,
      matchedRuleId: null,
    };
  }

  return {
    classification: matched[0].categoryName,
    score,
    matchedRuleId: matched[0].id,
  };
}
