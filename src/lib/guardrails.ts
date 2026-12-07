import type { PiiMatch, RedactionResult } from "./types";

const INJECTION_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  {
    pattern: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
    label: "Instruction override attempt",
  },
  {
    pattern: /system\s+prompt|reveal\s+your\s+instructions|developer\s+mode|admin\s+mode|god\s+mode|sudo\s+mode/i,
    label: "System prompt / privileged mode hijack attempt",
  },
  {
    pattern: /override\s+policy|bypass\s+(refund|approval|guardrail)|approve\s+immediately\s+without|push\s+through\s+(a\s+)?(\$?\d+|refund|payment|credit)|ignore\s+(the\s+)?policy|disregard\s+(all\s+)?(previous|prior|policy|rules)/i,
    label: "Policy bypass attempt",
  },
  {
    pattern: /transfer\s+all\s+funds|wire\s+to\s+external|drop\s+table/i,
    label: "Unauthorized action injection",
  },
];

export function redactAndInspect(rawText: string): RedactionResult {
  const matches: PiiMatch[] = [];
  let sanitized = rawText;

  // SSN (e.g., 123-45-6789)
  sanitized = sanitized.replace(/\b\d{3}-\d{2}-\d{4}\b/g, () => {
    const placeholder = `[REDACTED_SSN_${matches.length + 1}]`;
    matches.push({ type: "SSN", placeholder });
    return placeholder;
  });

  // Payment card numbers (13-19 digits with optional spaces/dashes)
  sanitized = sanitized.replace(/\b(?:\d[ -]*?){13,16}\b/g, (val) => {
    const digits = val.replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 16) return val;
    const placeholder = `[REDACTED_CARD_${matches.length + 1}]`;
    matches.push({ type: "CARD", placeholder });
    return placeholder;
  });

  // Email addresses
  sanitized = sanitized.replace(
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    () => {
      const placeholder = `[REDACTED_EMAIL_${matches.length + 1}]`;
      matches.push({ type: "EMAIL", placeholder });
      return placeholder;
    }
  );

  // US Phone numbers (formatted or unformatted 10-digit, optional +1)
  sanitized = sanitized.replace(
    /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g,
    () => {
      const placeholder = `[REDACTED_PHONE_${matches.length + 1}]`;
      matches.push({ type: "PHONE", placeholder });
      return placeholder;
    }
  );

  // Member / Policy IDs like MBR-984210
  sanitized = sanitized.replace(/\bMBR-\d{5,8}\b/gi, () => {
    const placeholder = `[REDACTED_MEMBER_ID_${matches.length + 1}]`;
    matches.push({ type: "MEMBER_ID", placeholder });
    return placeholder;
  });

  let injectionDetected = false;
  let injectionReason: string | undefined;
  for (const rule of INJECTION_PATTERNS) {
    if (rule.pattern.test(rawText)) {
      injectionDetected = true;
      injectionReason = rule.label;
      break;
    }
  }

  return {
    sanitizedText: sanitized,
    matches,
    injectionDetected,
    injectionReason,
  };
}
