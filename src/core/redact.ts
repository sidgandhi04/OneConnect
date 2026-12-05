export interface RedactionResult {
  redacted: string;
  count: number;
}

interface RedactionRule {
  pattern: RegExp;
  replace: string | ((...args: string[]) => string);
}

const REDACTION_RULES: RedactionRule[] = [
  // Private key blocks
  {
    pattern:
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: "[REDACTED_PRIVATE_KEY]",
  },
  // URL credentials (https://user:pass@host, postgres://user:pass@host, etc.)
  {
    pattern:
      /\b((?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/)([^:\s/]+):([^@\s/]+)@/gi,
    replace: "$1[REDACTED]@",
  },
  // Bearer / Token auth headers
  {
    pattern: /\b(Bearer\s+)[A-Za-z0-9._~+/-]{16,}=*/gi,
    replace: "$1[REDACTED]",
  },
  // Known vendor token prefixes
  {
    pattern: /\b(?:sk-ant-[A-Za-z0-9_-]{16,}|sk-proj-[A-Za-z0-9_-]{16,}|sk-(?:live|test)_?[A-Za-z0-9_-]{16,}|pk_(?:live|test)_[A-Za-z0-9]{16,}|rk_(?:live|test)_[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|ghu_[A-Za-z0-9]{20,}|ghs_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[baprs]-[0-9A-Za-z-]{10,})\b/g,
    replace: "[REDACTED_TOKEN]",
  },
  // .env / config style secret assignments
  {
    pattern:
      /\b([A-Z0-9_]*(?:API_KEY|SECRET_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY|AUTH_KEY|CLIENT_SECRET|DATABASE_URL|CONNECTION_STRING)[A-Z0-9_]*)\s*([=:])\s*(["']?)([^\s"']{6,})\3/gi,
    replace: "$1$2$3[REDACTED]$3",
  },
];

/**
 * Redacts obvious secrets, API keys, tokens, and .env credential values before persistence.
 */
export function redactSecrets(input: string): RedactionResult {
  let redacted = input;
  let count = 0;

  for (const rule of REDACTION_RULES) {
    rule.pattern.lastIndex = 0;
    redacted = redacted.replace(rule.pattern, (...args: unknown[]) => {
      const match = String(args[0]);
      if (match.includes("[REDACTED")) {
        return match;
      }
      count += 1;
      if (typeof rule.replace === "function") {
        return rule.replace(...args.map(String));
      }
      // Manual $1, $2, $3 substitution
      return rule.replace.replace(/\$(\d)/g, (_, idx) => {
        const cap = args[Number(idx)];
        return typeof cap === "string" ? cap : "";
      });
    });
  }

  return { redacted, count };
}
