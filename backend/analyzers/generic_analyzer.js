import { CATEGORIES, SEVERITIES, makeIssue, getLineSnippet } from './schema.js';

const SECRET_ASSIGN_RE =
  /\b(password|passwd|pwd|secret|api_?key|access_?key|auth_?token|private_?key|db_?pass|jwt_?secret)\s*[:=]\s*(["'])(.+?)\2/i;
const SECRET_LITERAL_RE =
  /(sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/;
const PLACEHOLDER_SECRETS = new Set(['changeme', 'your-key', 'your_api_key', 'placeholder', 'example', 'xxx', 'test']);

const BRACE_DELIMITED_LANGS = new Set([
  'c', 'cpp', 'java', 'csharp', 'go', 'rust', 'kotlin', 'swift', 'dart', 'scala', 'php', 'css', 'solidity',
]);

const COMMENT_PREFIX_BY_LANG = {
  sql: '--',
  python: '#',
  ruby: '#',
  bash: '#',
  powershell: '#',
  yaml: '#',
  dockerfile: '#',
  perl: '#',
  r: '#',
  elixir: '#',
  julia: '#',
  lua: '--',
  haskell: '--',
};

/**
 * Checks structural delimiter balance (braces, parens, brackets, quotes, block comments).
 */
function checkBalancedDelimiters(code, lines, issues, checkStrings = true) {
  const stack = [];
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const closing = { ')': '(', ']': '[', '}': '{' };

  let inSingle = false;
  let inDouble = false;
  let inBlockComment = false;
  let blockCommentStartLine = 1;
  let lineNum = 1;
  let col = 0;

  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === '\n') {
      if (checkStrings && (inSingle || inDouble)) {
        issues.push(
          makeIssue({
            ruleId: 'GEN_UNCLOSED_STRING',
            category: CATEGORIES.SYNTAX,
            severity: SEVERITIES.CRITICAL,
            line: lineNum,
            column: col || 1,
            title: 'Unclosed string quote',
            simpleExplanation: `A text quote on line ${lineNum} was opened and never closed before the end of the line.`,
            technicalExplanation: 'Unterminated string literal before newline.',
            whyItMatters: 'Missing quotes break compilation or cause the rest of the file to parse incorrectly.',
            howToFix: 'Add the matching closing quote at the end of the string.',
            snippet: getLineSnippet(lines, lineNum),
          })
        );
        inSingle = false;
        inDouble = false;
      }
      lineNum += 1;
      col = 0;
      continue;
    }

    col += 1;

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
        col += 1;
      }
      continue;
    }

    if (inSingle) {
      if (ch === '\\') {
        i += 1;
        col += 1;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }

    if (inDouble) {
      if (ch === '\\') {
        i += 1;
        col += 1;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      while (i + 1 < code.length && code[i + 1] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      blockCommentStartLine = lineNum;
      i += 1;
      col += 1;
      continue;
    }
    if (checkStrings && ch === "'") {
      inSingle = true;
      continue;
    }
    if (checkStrings && ch === '"') {
      inDouble = true;
      continue;
    }

    if (pairs[ch]) {
      stack.push({ ch, line: lineNum, col });
    } else if (closing[ch]) {
      if (stack.length === 0 || stack[stack.length - 1].ch !== closing[ch]) {
        issues.push(
          makeIssue({
            ruleId: 'GEN_UNMATCHED_CLOSING',
            category: CATEGORIES.SYNTAX,
            severity: SEVERITIES.CRITICAL,
            line: lineNum,
            column: col,
            title: `Unexpected closing '${ch}'`,
            simpleExplanation: `Found '${ch}' on line ${lineNum} with no matching opening '${closing[ch]}'.`,
            technicalExplanation: `Unmatched closing delimiter '${ch}'.`,
            whyItMatters: 'Mismatched brackets or braces prevent the compiler/parser from building the program.',
            howToFix: `Remove the extra '${ch}' or add the missing '${closing[ch]}' earlier.`,
            snippet: getLineSnippet(lines, lineNum),
          })
        );
      } else {
        stack.pop();
      }
    }
  }

  if (inBlockComment) {
    issues.push(
      makeIssue({
        ruleId: 'GEN_UNCLOSED_COMMENT',
        category: CATEGORIES.SYNTAX,
        severity: SEVERITIES.HIGH,
        line: blockCommentStartLine,
        title: 'Unclosed /* comment */ block',
        simpleExplanation: `A block comment opened with '/*' on line ${blockCommentStartLine} was never closed with '*/'.`,
        technicalExplanation: 'Unterminated multi-line block comment.',
        whyItMatters: 'Everything after /* gets treated as a comment and ignored by the compiler.',
        howToFix: "Add '*/' where the comment is meant to end.",
        snippet: getLineSnippet(lines, blockCommentStartLine),
      })
    );
  }

  for (const leftover of stack) {
    issues.push(
      makeIssue({
        ruleId: 'GEN_UNCLOSED_BRACKET',
        category: CATEGORIES.SYNTAX,
        severity: SEVERITIES.CRITICAL,
        line: leftover.line,
        column: leftover.col,
        title: `Unclosed '${leftover.ch}'`,
        simpleExplanation: `'${leftover.ch}' opened on line ${leftover.line} is missing its matching '${pairs[leftover.ch]}'.`,
        technicalExplanation: `Unclosed delimiter '${leftover.ch}' opened at line ${leftover.line}.`,
        whyItMatters: 'All opened brackets and braces must be closed for the program to parse.',
        howToFix: `Add '${pairs[leftover.ch]}' at the end of the matching block or expression.`,
        snippet: getLineSnippet(lines, leftover.line),
      })
    );
  }
}

/**
 * Data-driven rule table covering compiled, scripting, web, query, and DevOps languages.
 */
const LANGUAGE_RULES = [
  // C / C++
  {
    langs: ['c', 'cpp'],
    ruleId: 'C_GETS_OVERFLOW',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\bgets\s*\(/,
    title: 'Critical buffer overflow risk: gets()',
    simple: (ln) => `Line ${ln} uses gets(), which reads input with zero size limit.`,
    tech: 'gets() performs unbounded stack/heap writes (removed in C11).',
    why: 'Typing more characters than the buffer holds crashes the app or lets attackers hijack execution.',
    fix: 'Use fgets(buffer, sizeof(buffer), stdin) instead.',
    autoFix: (line) => line.replace(/\bgets\s*\(\s*([A-Za-z_]\w*)\s*\)/g, 'fgets($1, sizeof($1), stdin)'),
    fixMessage: (ln) => `Line ${ln}: replaced unsafe gets() with bounded fgets().`,
  },
  {
    langs: ['c', 'cpp'],
    ruleId: 'C_UNSAFE_STRING_FN',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.HIGH,
    pattern: /\b(strcpy|strcat|sprintf)\s*\(/,
    title: 'Unsafe C string function without size check',
    simple: (ln) => `Line ${ln} uses strcpy/strcat/sprintf without checking destination buffer capacity.`,
    tech: 'Unbounded C string copy/format function can overflow destination memory.',
    why: 'Buffer overflows corrupt adjacent memory and introduce severe security vulnerabilities.',
    fix: 'Use size-bounded alternatives like snprintf() or strncpy() / strncat().',
  },
  {
    langs: ['c', 'cpp'],
    ruleId: 'C_SYSTEM_CMD',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.HIGH,
    pattern: /\bsystem\s*\(/,
    title: "Shell command execution via 'system()'",
    simple: (ln) => `Line ${ln} invokes a system shell using system().`,
    tech: 'system() spawns a shell and risks command injection and PATH hijacking.',
    why: 'Untrusted input or manipulated PATH variables can run unintended OS commands.',
    fix: 'Use native library APIs or execve() with fixed arguments instead of system().',
  },
  {
    langs: ['c', 'cpp'],
    ruleId: 'C_ASSIGN_IN_COND',
    category: CATEGORIES.BUG,
    severity: SEVERITIES.HIGH,
    pattern: /\b(if|while)\s*\(\s*[A-Za-z_]\w*(?:\[[^\]]+\])?\s*=\s*[^=]/,
    title: "Used '=' instead of '==' in condition",
    simple: (ln) => `Line ${ln} uses '=' (assignment) inside an if/while condition instead of '==' (comparison).`,
    tech: 'Assignment expression used directly inside conditional.',
    why: 'Instead of comparing, it overwrites the variable and causes subtle logic bugs.',
    fix: "Replace '=' with '==' when comparing two values.",
    autoFix: (line) => line.replace(/(\b(?:if|while)\s*\(\s*[A-Za-z_]\w*(?:\[[^\]]+\])?\s*)=(?!=)/, '$1=='),
    fixMessage: (ln) => `Line ${ln}: replaced '=' with '==' in conditional check.`,
  },

  // Java
  {
    langs: ['java'],
    ruleId: 'JAVA_SQLI',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\b(?:executeQuery|executeUpdate|execute)\s*\(.*\+/,
    title: 'SQL Injection via string concatenation',
    simple: (ln) => `Line ${ln} joins variables directly into a SQL query with '+'.`,
    tech: 'Dynamic SQL concatenation inside JDBC Statement execution.',
    why: 'Attackers can manipulate inputs to bypass checks or extract database tables.',
    fix: 'Use PreparedStatement with ? placeholders and setString()/setInt().',
  },
  {
    langs: ['java'],
    ruleId: 'JAVA_STRING_EQ',
    category: CATEGORIES.BUG,
    severity: SEVERITIES.HIGH,
    pattern: /\b[A-Za-z_]\w*\s*==\s*"[^"]*"|"[^"]*"\s*==\s*[A-Za-z_]\w*/,
    title: "Comparing Java Strings with '=='",
    simple: (ln) => `Line ${ln} compares text with '==', checking object memory identity instead of text content.`,
    tech: 'Reference equality == used on java.lang.String.',
    why: 'Strings from user input or databases can have the exact same text and still fail == checks.',
    fix: 'Use "literal".equals(variable) instead.',
    autoFix: (line) => line.replace(/([A-Za-z_]\w*)\s*==\s*("[^"]*")/g, '$2.equals($1)'),
    fixMessage: (ln) => `Line ${ln}: replaced String '==' comparison with .equals().`,
  },
  {
    langs: ['java', 'csharp', 'kotlin', 'swift', 'scala'],
    ruleId: 'EMPTY_CATCH',
    category: CATEGORIES.BUG,
    severity: SEVERITIES.MEDIUM,
    pattern: /catch\s*\([^)]*\)\s*\{\s*\}/,
    title: 'Empty catch block swallows exception',
    simple: (ln) => `Line ${ln} catches an error and silently ignores it.`,
    tech: 'Empty catch handler suppresses runtime exceptions.',
    why: 'Errors vanish without logs or alerts, hiding broken logic.',
    fix: 'Log the error or rethrow a clear exception.',
  },

  // Go
  {
    langs: ['go'],
    ruleId: 'GO_SQLI',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\b(?:Query|QueryRow|Exec)(?:Context)?\s*\(\s*fmt\.Sprintf\b/,
    title: 'Go SQL Injection via fmt.Sprintf',
    simple: (ln) => `Line ${ln} builds a database query using fmt.Sprintf instead of placeholders.`,
    tech: 'Dynamic SQL formatted via fmt.Sprintf inside database/sql call.',
    why: 'Attackers can inject SQL syntax through formatted user inputs.',
    fix: 'Pass parameterized placeholders ($1 or ?) as separate arguments to Query/Exec.',
  },
  {
    langs: ['go'],
    ruleId: 'GO_CMD_INJECTION',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\bexec\.Command(?:Context)?\s*\(\s*"(?:sh|bash|cmd)"\s*,\s*"-c"/,
    title: 'Shell command injection risk in exec.Command',
    simple: (ln) => `Line ${ln} runs a command through a shell ("sh -c"), which is unsafe with dynamic input.`,
    tech: 'Shell invocation via exec.Command("sh", "-c", ...).',
    why: 'Special characters like ; or && in user input can execute extra OS commands.',
    fix: 'Invoke the binary directly with explicit argument slices: exec.Command("tool", arg1, arg2).',
  },
  {
    langs: ['go'],
    ruleId: 'GO_WEAK_CRYPTO',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.MEDIUM,
    pattern: /\b(?:md5\.New|md5\.Sum|sha1\.New|sha1\.Sum)\b/,
    title: 'Weak cryptographic hash (MD5 / SHA-1)',
    simple: (ln) => `Line ${ln} uses MD5 or SHA-1, which are cryptographically broken.`,
    tech: 'Use of weak hash primitive (crypto/md5 or crypto/sha1).',
    why: 'Attackers can generate hash collisions or crack sensitive digests quickly.',
    fix: 'Use crypto/sha256 or golang.org/x/crypto/bcrypt for passwords.',
  },
  {
    langs: ['go'],
    ruleId: 'GO_IGNORED_ERROR',
    category: CATEGORIES.BUG,
    severity: SEVERITIES.MEDIUM,
    pattern: /^\s*_\s*=\s*[A-Za-z_][\w.]*\(/,
    title: 'Ignored Go error return value',
    simple: (ln) => `Line ${ln} explicitly discards the return value/error with '_ = ...'.`,
    tech: 'Blank identifier suppresses returned error.',
    why: 'If that operation fails (file write, close, JSON marshal), the program continues in a broken state.',
    fix: 'Capture and check `if err != nil { return err }`.',
  },

  // Rust
  {
    langs: ['rust'],
    ruleId: 'RUST_UNWRAP',
    category: CATEGORIES.BUG,
    severity: SEVERITIES.MEDIUM,
    pattern: /\.unwrap\s*\(\s*\)/,
    title: 'Panic risk from .unwrap()',
    simple: (ln) => `Line ${ln} calls .unwrap(), which crashes the entire thread if the value is None or Err.`,
    tech: 'Unchecked Result/Option unwrapping via .unwrap().',
    why: 'Unexpected empty inputs or I/O errors will cause a runtime panic.',
    fix: 'Propagate errors cleanly with `?`, or handle both variants with `match` / `.unwrap_or_default()`.',
  },
  {
    langs: ['rust'],
    ruleId: 'RUST_UNSAFE_BLOCK',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.HIGH,
    pattern: /\bunsafe\s*\{/,
    title: 'Unsafe Rust block bypasses compiler safety',
    simple: (ln) => `Line ${ln} enters an 'unsafe' block, turning off Rust's memory safety guarantees.`,
    tech: 'Manual unsafe block requires invariant verification.',
    why: 'Dereferencing raw pointers or invalid invariants inside unsafe blocks causes memory corruption.',
    fix: 'Use safe Rust abstractions where possible, or document the exact safety invariant.',
  },
  {
    langs: ['rust'],
    ruleId: 'RUST_SHELL_CMD',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.HIGH,
    pattern: /Command::new\s*\(\s*"(?:sh|bash|cmd)"\s*\)/,
    title: 'Shell wrapper in Command::new()',
    simple: (ln) => `Line ${ln} spawns a shell process instead of invoking the target program directly.`,
    tech: 'Subprocess shell invocation risks command injection.',
    why: 'Passing untrusted values to a shell command lets attackers inject extra commands.',
    fix: 'Pass the program name directly to Command::new("program").arg(...).',
  },

  // C#
  {
    langs: ['csharp'],
    ruleId: 'CS_SQLI',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\bnew\s+SqlCommand\s*\(.*(?:\+|\$["'])/,
    title: 'SQL Injection in SqlCommand',
    simple: (ln) => `Line ${ln} builds a SQL query by combining strings or $"" interpolation.`,
    tech: 'Unparameterized SqlCommand query string.',
    why: 'Attackers can enter SQL characters to steal or modify database records.',
    fix: 'Use `@param` placeholders with `cmd.Parameters.AddWithValue(...)` or typed parameters.',
  },
  {
    langs: ['csharp'],
    ruleId: 'CS_BINARY_FORMATTER',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\bBinaryFormatter\b/,
    title: 'Insecure deserialization with BinaryFormatter',
    simple: (ln) => `Line ${ln} uses BinaryFormatter, which Microsoft flags as dangerously insecure.`,
    tech: 'BinaryFormatter allows remote code execution on untrusted payloads.',
    why: 'Crafted serialized bytes can execute arbitrary code during deserialization.',
    fix: 'Use System.Text.Json (JsonSerializer) instead.',
  },

  // PHP
  {
    langs: ['php'],
    ruleId: 'PHP_SQLI',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\b(?:mysqli_query|mysql_query|->query)\s*\(.*\$_(?:GET|POST|REQUEST|COOKIE)\b|\b(?:SELECT|INSERT|UPDATE|DELETE)\b.*\$_(?:GET|POST|REQUEST)\b/i,
    title: 'Critical PHP SQL Injection from user input',
    simple: (ln) => `Line ${ln} inserts $_GET/$_POST user input directly inside a SQL query.`,
    tech: 'Direct superglobal interpolation in SQL query.',
    why: 'Anyone visiting the page can run arbitrary SQL against your database.',
    fix: 'Use PDO prepared statements (`$stmt = $pdo->prepare(...)` + `$stmt->execute([$val])`).',
  },
  {
    langs: ['php'],
    ruleId: 'PHP_XSS',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.HIGH,
    pattern: /\b(?:echo|print)\s+.*\$_(?:GET|POST|REQUEST)\b/,
    title: 'Cross-Site Scripting (XSS) in PHP output',
    simple: (ln) => `Line ${ln} prints raw user input ($_GET/$_POST) directly into the HTML page.`,
    tech: 'Unescaped superglobal echoed to HTML response.',
    why: 'Attackers can send links containing <script> tags that run in victims’ browsers.',
    fix: 'Escape output with htmlspecialchars($input, ENT_QUOTES, "UTF-8").',
  },
  {
    langs: ['php'],
    ruleId: 'PHP_RCE',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\b(?:eval|shell_exec|exec|system|passthru|unserialize)\s*\(/,
    title: 'Dangerous PHP execution / deserialization call',
    simple: (ln) => `Line ${ln} uses a high-risk PHP function (eval/exec/system/unserialize).`,
    tech: 'Potentially unsafe OS command execution or object deserialization sink.',
    why: 'If user input reaches this call, attackers gain full control of the server.',
    fix: 'Avoid eval/shell commands and use json_decode() instead of unserialize().',
  },

  // Ruby
  {
    langs: ['ruby'],
    ruleId: 'RUBY_SQLI',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\.where\s*\(\s*"[^"]*#\{/,
    title: 'ActiveRecord SQL Injection via string interpolation',
    simple: (ln) => `Line ${ln} interpolates #{...} directly inside a .where("...") SQL condition.`,
    tech: 'Unparameterized Ruby string interpolation in ActiveRecord .where().',
    why: 'Untrusted parameters can alter the SQL query structure.',
    fix: 'Use hash or placeholder syntax: `.where(name: params[:name])` or `.where("name = ?", val)`.',
  },
  {
    langs: ['ruby'],
    ruleId: 'RUBY_UNSAFE_EVAL',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\b(?:eval|Marshal\.load|YAML\.load)\s*\(/,
    title: 'Unsafe Ruby eval / Marshal.load / YAML.load',
    simple: (ln) => `Line ${ln} uses eval, Marshal.load, or YAML.load, which can execute malicious input.`,
    tech: 'Arbitrary code execution via dynamic evaluation or unsafe deserialization.',
    why: 'Untrusted strings or YAML/Marshal payloads can run arbitrary Ruby code.',
    fix: 'Use YAML.safe_load or JSON.parse instead.',
    autoFix: (line) => line.replace(/\bYAML\.load\s*\(/g, 'YAML.safe_load('),
    fixMessage: (ln) => `Line ${ln}: switched YAML.load() to YAML.safe_load().`,
  },

  // Kotlin / Swift
  {
    langs: ['kotlin'],
    ruleId: 'KT_FORCE_UNWRAP',
    category: CATEGORIES.BUG,
    severity: SEVERITIES.MEDIUM,
    pattern: /\w+!!/,
    title: "Unsafe null-assertion operator '!!'",
    simple: (ln) => `Line ${ln} uses '!!', which immediately crashes with NullPointerException if the value is null.`,
    tech: 'Non-null asserted call (!!) defeats Kotlin null safety.',
    why: 'Any unexpected null value will crash the app at runtime.',
    fix: 'Use safe calls `?.` with Elvis fallback `?:` instead of `!!`.',
  },
  {
    langs: ['swift'],
    ruleId: 'SWIFT_FORCE_TRY_UNWRAP',
    category: CATEGORIES.BUG,
    severity: SEVERITIES.MEDIUM,
    pattern: /\btry!\s+/,
    title: "Force-try 'try!' crashes on errors",
    simple: (ln) => `Line ${ln} uses 'try!', which forcefully crashes the app if the operation throws an error.`,
    tech: 'Forceful error-propagation bypass via try!.',
    why: 'Any recoverable error (bad JSON, missing file) terminates the process immediately.',
    fix: 'Use `do { try ... } catch { ... }` or optional `try?`.',
  },

  // Bash / Shell
  {
    langs: ['bash'],
    ruleId: 'BASH_PIPE_EXEC',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /\b(?:curl|wget)\b.*\|\s*(?:ba)?sh\b/,
    title: 'Piping remote download directly into shell',
    simple: (ln) => `Line ${ln} downloads a script from the internet and executes it immediately with sh/bash.`,
    tech: 'Unverified remote code execution pattern (curl | bash).',
    why: 'If the server or network is compromised, malicious commands execute instantly without review.',
    fix: 'Download the script first, verify its checksum/contents, and then execute it.',
  },
  {
    langs: ['bash'],
    ruleId: 'BASH_CHMOD_777',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.HIGH,
    pattern: /\bchmod\s+(?:-R\s+)?777\b/,
    title: 'Overly permissive chmod 777',
    simple: (ln) => `Line ${ln} sets permissions to 777, letting anyone on the system read, edit, and run the files.`,
    tech: 'World-writable and executable file permissions (0777).',
    why: 'Any unprivileged user or compromised service can tamper with your scripts or secrets.',
    fix: 'Use restrictive permissions such as `chmod 755` (scripts) or `chmod 600` (secrets).',
    autoFix: (line) => line.replace(/\bchmod\s+(-R\s+)?777\b/g, 'chmod $1750'),
    fixMessage: (ln) => `Line ${ln}: tightened chmod 777 to chmod 750.`,
  },
  {
    langs: ['bash'],
    ruleId: 'BASH_UNQUOTED_RM',
    category: CATEGORIES.BUG,
    severity: SEVERITIES.CRITICAL,
    pattern: /\brm\s+-[^\n]*\s+\$[A-Za-z_]\w*(?!["}])/,
    title: 'Unquoted variable in rm command',
    simple: (ln) => `Line ${ln} runs 'rm' with an unquoted $variable; spaces or empty values can delete the wrong files!`,
    tech: 'Unquoted shell expansion in destructive rm command.',
    why: 'If the variable contains spaces or evaluates with a trailing slash, rm can wipe critical directories.',
    fix: 'Always quote variables in shell scripts: `rm -rf "${TARGET_DIR}"`.',
  },

  // SQL
  {
    langs: ['sql'],
    ruleId: 'SQL_SELECT_STAR',
    category: CATEGORIES.QUALITY,
    severity: SEVERITIES.LOW,
    pattern: /\bSELECT\s+\*/i,
    title: 'Avoid SELECT * in SQL queries',
    simple: (ln) => `Line ${ln} selects every column with '*', even fields you may not need.`,
    tech: 'SELECT * couples application logic to table schema and fetches extra columns.',
    why: 'It increases network/memory load and can accidentally expose sensitive columns.',
    fix: 'List only the columns you need (e.g., SELECT id, name, email).',
  },

  // HTML
  {
    langs: ['html'],
    ruleId: 'HTML_INLINE_HANDLER',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.MEDIUM,
    pattern: /\bon\w+\s*=/i,
    title: 'Inline event handler attribute',
    simple: (ln) => `Line ${ln} puts JavaScript directly inside an HTML attribute (like onclick=...).`,
    tech: 'Inline DOM event handler weakens Content Security Policy (CSP).',
    why: 'Inline scripts make XSS protections harder to enforce and mix markup with logic.',
    fix: 'Attach events cleanly in JS using element.addEventListener(...).',
  },
  {
    langs: ['html'],
    ruleId: 'HTML_TABNABBING',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.MEDIUM,
    pattern: /target\s*=\s*["']_blank["']/i,
    condition: (line) => !/rel\s*=\s*["'][^"']*noopener/i.test(line),
    title: 'External link missing rel="noopener noreferrer"',
    simple: (ln) => `Line ${ln} opens a new tab with target="_blank" without rel="noopener noreferrer".`,
    tech: 'Anchor with target="_blank" lacks noopener isolation.',
    why: 'Older browsers allow the opened page to access window.opener and redirect your tab.',
    fix: 'Add rel="noopener noreferrer" alongside target="_blank".',
    autoFix: (line) => line.replace(/(target\s*=\s*["']_blank["'])/i, '$1 rel="noopener noreferrer"'),
    fixMessage: (ln) => `Line ${ln}: added rel="noopener noreferrer" to target="_blank" link.`,
  },
  {
    langs: ['html'],
    ruleId: 'HTML_MISSING_ALT',
    category: CATEGORIES.QUALITY,
    severity: SEVERITIES.LOW,
    pattern: /<img\b/i,
    condition: (line) => !/\balt\s*=/i.test(line),
    title: 'Image tag missing alt description',
    simple: (ln) => `The <img> tag on line ${ln} has no alt="..." description.`,
    tech: 'Image element lacks alt attribute for accessibility.',
    why: 'Screen readers rely on alt text for accessibility, and browsers show it when images fail to load.',
    fix: 'Add alt="description" (or alt="" if purely decorative).',
  },

  // YAML
  {
    langs: ['yaml'],
    ruleId: 'YAML_TAB_INDENT',
    category: CATEGORIES.SYNTAX,
    severity: SEVERITIES.CRITICAL,
    pattern: /^\t+/,
    matchRaw: true,
    title: 'Tabs are invalid in YAML indentation',
    simple: (ln) => `Line ${ln} starts with a Tab character, which YAML files strictly forbid.`,
    tech: 'Tab character used for YAML indentation.',
    why: 'YAML parsers immediately crash with a syntax error whenever tabs appear in indentation.',
    fix: 'Replace leading tabs with 2 spaces per indentation level.',
    autoFix: (line) => line.replace(/^\t+/, (tabs) => '  '.repeat(tabs.length)),
    fixMessage: (ln) => `Line ${ln}: converted forbidden YAML tab indentation into spaces.`,
  },
  {
    langs: ['yaml'],
    ruleId: 'YAML_PRIVILEGED_CONTAINER',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.HIGH,
    pattern: /\bprivileged\s*:\s*true\b/i,
    title: 'Privileged container enabled in config',
    simple: (ln) => `Line ${ln} grants 'privileged: true', giving the container full access to the host machine.`,
    tech: 'Privileged execution flag bypasses container isolation.',
    why: 'If the app inside is compromised, attackers can break out onto the host system.',
    fix: 'Set privileged: false and grant only specific needed Linux capabilities.',
  },

  // Dockerfile
  {
    langs: ['dockerfile'],
    ruleId: 'DOCKER_LATEST_TAG',
    category: CATEGORIES.QUALITY,
    severity: SEVERITIES.MEDIUM,
    pattern: /^FROM\s+[^\s:@]+(?::latest)?\s*$/i,
    title: 'Unpinned Docker base image (:latest or missing tag)',
    simple: (ln) => `Line ${ln} uses an unpinned base image without a specific version tag.`,
    tech: 'FROM instruction relies on mutable latest tag.',
    why: 'Future builds can silently pull breaking updates and fail unpredictably.',
    fix: 'Pin an explicit version tag (e.g., `FROM node:22-alpine`).',
  },
  {
    langs: ['dockerfile'],
    ruleId: 'DOCKER_ADD_URL',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.MEDIUM,
    pattern: /^ADD\s+https?:\/\//i,
    title: 'Remote download via ADD in Dockerfile',
    simple: (ln) => `Line ${ln} uses ADD with an HTTP/HTTPS URL instead of verifying the download.`,
    tech: 'Docker ADD fetches remote URLs without checksum verification.',
    why: 'Remote files can change or be tampered with without failing the build.',
    fix: 'Use `COPY` for local files or `RUN curl ...` with checksum verification.',
  },

  // XML
  {
    langs: ['xml'],
    ruleId: 'XML_XXE_ENTITY',
    category: CATEGORIES.SECURITY,
    severity: SEVERITIES.CRITICAL,
    pattern: /<!ENTITY\s+\w+\s+SYSTEM\b/i,
    title: 'External XML Entity (XXE) declaration',
    simple: (ln) => `Line ${ln} declares an external SYSTEM entity, which can read local server files.`,
    tech: 'DTD external entity declaration enables XXE attacks.',
    why: 'Attackers can use external entities to exfiltrate /etc/passwd or internal endpoints.',
    fix: 'Disable external entities / DTD processing in your XML parser.',
  },

  // CSS
  {
    langs: ['css'],
    ruleId: 'CSS_IMPORTANT_OVERUSE',
    category: CATEGORIES.QUALITY,
    severity: SEVERITIES.LOW,
    pattern: /!important\b/,
    title: 'Use of !important override in CSS',
    simple: (ln) => `Line ${ln} uses !important, forcing this style to override normal CSS specificity.`,
    tech: '!important declaration breaks natural CSS cascade.',
    why: 'Overusing !important makes styles painful to maintain and override later.',
    fix: 'Use cleaner selector specificity instead of !important.',
  },
];

function analyzeJson(code, lines) {
  const issues = [];
  let improvedCode = code;
  const appliedFixes = [];

  try {
    const parsed = JSON.parse(code);
    const formatted = JSON.stringify(parsed, null, 2);
    if (formatted !== code.trim()) {
      improvedCode = formatted;
      appliedFixes.push('Formatted JSON cleanly with 2-space indentation.');
    }
  } catch (err) {
    const msg = err.message || 'Invalid JSON syntax';
    const posMatch = msg.match(/position\s+(\d+)/i);
    let line = 1;
    let column = 1;
    if (posMatch) {
      const pos = Number(posMatch[1]);
      const slice = code.slice(0, pos);
      const parts = slice.split(/\r?\n/);
      line = parts.length;
      column = parts[parts.length - 1].length + 1;
    }

    issues.push(
      makeIssue({
        ruleId: 'JSON_SYNTAX_ERROR',
        category: CATEGORIES.SYNTAX,
        severity: SEVERITIES.CRITICAL,
        line,
        column,
        title: 'Invalid JSON syntax',
        simpleExplanation: `JSON could not be parsed near line ${line}: ${msg}.`,
        technicalExplanation: msg,
        whyItMatters: 'JSON is strict — trailing commas, single quotes, or missing quotes cause parsers to reject the whole file.',
        howToFix: 'Use double quotes " around all keys and text values, and remove any trailing commas.',
        snippet: getLineSnippet(lines, line),
      })
    );
  }

  return {
    issues,
    metrics: {
      lines: lines.length,
      nonEmptyLines: lines.filter((l) => l.trim().length > 0).length,
      functions: 0,
      classes: 0,
      maxNesting: 0,
    },
    improvedCode,
    appliedFixes,
  };
}

/**
 * Universal + specialized analyzer supporting all compiled, scripting, web, query, config, and unknown languages.
 */
export function analyzeGenericLanguage(code, language = 'universal', targetFix = null) {
  const lines = code.split(/\r?\n/);
  if (language === 'json') {
    return analyzeJson(code, lines);
  }

  const issues = [];
  const appliedFixes = [];
  const outLines = [...lines];
  const commentPrefix = COMMENT_PREFIX_BY_LANG[language] || '//';

  if (BRACE_DELIMITED_LANGS.has(language) || language === 'universal') {
    checkBalancedDelimiters(code, lines, issues, language !== 'rust');
  }

  // Language-wide SQL check
  if (language === 'sql') {
    lines.forEach((rawLine, idx) => {
      const trimmed = rawLine.trim();
      if (/^(?:DELETE\s+FROM|UPDATE\s+\w+)\b/i.test(trimmed) && !/\bWHERE\b/i.test(code)) {
        issues.push(
          makeIssue({
            ruleId: 'SQL_NO_WHERE',
            category: CATEGORIES.BUG,
            severity: SEVERITIES.CRITICAL,
            line: idx + 1,
            title: 'DELETE/UPDATE without WHERE clause',
            simpleExplanation: `Line ${idx + 1} modifies or deletes rows without a WHERE filter, affecting EVERY row in the table!`,
            technicalExplanation: 'Destructive DML statement lacks a WHERE predicate.',
            whyItMatters: 'Running this accidentally wipes or overwrites the entire database table.',
            howToFix: 'Add a specific WHERE condition (e.g., WHERE id = ?) before running.',
            snippet: trimmed,
          })
        );
      }
    });
  }

  // Dockerfile root user check
  if (language === 'dockerfile' && /\bFROM\b/i.test(code) && !/^\s*USER\s+(?!root\b)\S+/im.test(code)) {
    issues.push(
      makeIssue({
        ruleId: 'DOCKER_ROOT_USER',
        category: CATEGORIES.SECURITY,
        severity: SEVERITIES.MEDIUM,
        line: 1,
        title: 'Container runs as root (missing USER directive)',
        simpleExplanation: 'This Dockerfile does not switch to a non-root USER before starting the app.',
        technicalExplanation: 'Missing non-root USER instruction defaults container runtime to UID 0.',
        whyItMatters: 'If an attacker exploits your app, running as root gives them elevated container privileges.',
        howToFix: 'Add a non-root user instruction such as `USER node` or `USER appuser`.',
        snippet: getLineSnippet(lines, 1),
      })
    );
  }

  lines.forEach((rawLine, idx) => {
    const lineNum = idx + 1;
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    if (
      trimmed.startsWith('//') ||
      trimmed.startsWith('--') ||
      (trimmed.startsWith('#') && !trimmed.startsWith('#include') && !trimmed.startsWith('#!'))
    ) {
      if (/\b(?:TODO|FIXME|HACK|XXX)\b/i.test(trimmed)) {
        issues.push(
          makeIssue({
            ruleId: 'UNIV_TODO_MARKER',
            category: CATEGORIES.QUALITY,
            severity: SEVERITIES.LOW,
            line: lineNum,
            title: 'Unresolved TODO / FIXME note',
            simpleExplanation: `Line ${lineNum} has a developer reminder comment (${trimmed.slice(0, 60)}).`,
            technicalExplanation: 'Pending TODO/FIXME marker left in source file.',
            whyItMatters: 'Unfinished reminders often track incomplete edge cases or temporary workarounds.',
            howToFix: 'Complete the pending work or track it in an issue tracker and clean up the comment.',
            snippet: trimmed,
          })
        );
      }
      return;
    }

    // Universal hardcoded secret detection (works in ANY language!)
    const secMatch = trimmed.match(SECRET_ASSIGN_RE);
    const hasSecretLiteral = SECRET_LITERAL_RE.test(trimmed);
    if ((secMatch && !PLACEHOLDER_SECRETS.has(secMatch[3].trim().toLowerCase())) || hasSecretLiteral) {
      issues.push(
        makeIssue({
          ruleId: 'UNIV_HARDCODED_SECRET',
          category: CATEGORIES.SECURITY,
          severity: SEVERITIES.CRITICAL,
          line: lineNum,
          title: secMatch
            ? `Hardcoded secret in '${secMatch[1]}'`
            : 'Exposed API key or private key literal',
          simpleExplanation: `Line ${lineNum} appears to store a real password, API key, or private key directly inside source code.`,
          technicalExplanation: 'Hardcoded credential literal detected.',
          whyItMatters: 'Anyone with read access to this repository or build artifact can steal and misuse the credential.',
          howToFix: 'Move credentials to environment variables or a secret manager instead of hardcoding.',
          snippet: trimmed,
        })
      );
    }

    // Universal unencrypted HTTP URL check (excluding localhost/127.0.0.1/schemas)
    if (/["']http:\/\/(?!localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b|www\.w3\.org\b|schemas\.)[A-Za-z0-9.-]+/i.test(trimmed)) {
      const ruleId = 'UNIV_INSECURE_HTTP';
      issues.push(
        makeIssue({
          ruleId,
          category: CATEGORIES.SECURITY,
          severity: SEVERITIES.MEDIUM,
          line: lineNum,
          title: 'Unencrypted HTTP URL instead of HTTPS',
          simpleExplanation: `Line ${lineNum} connects over plain 'http://' instead of encrypted 'https://'.`,
          technicalExplanation: 'Plaintext HTTP endpoint lacks TLS transport encryption.',
          whyItMatters: 'Data sent over plain HTTP can be read or altered by anyone on the network.',
          howToFix: 'Upgrade the URL to https:// if the endpoint supports TLS.',
          snippet: trimmed,
          autoFixable: true,
        })
      );
      if (!targetFix || (targetFix.ruleId === ruleId && targetFix.line === lineNum)) {
        const next = outLines[idx].replace(/http:\/\/(?!localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b)/gi, 'https://');
        if (next !== outLines[idx]) {
          outLines[idx] = next;
          appliedFixes.push(`Line ${lineNum}: upgraded insecure http:// URL to https://.`);
        }
      }
    }

    // Universal trailing whitespace / long line quality checks (non-intrusive)
    if (rawLine.length > 130 && !trimmed.startsWith('http')) {
      issues.push(
        makeIssue({
          ruleId: 'UNIV_LONG_LINE',
          category: CATEGORIES.QUALITY,
          severity: SEVERITIES.LOW,
          line: lineNum,
          title: `Long line (${rawLine.length} characters)`,
          simpleExplanation: `Line ${lineNum} is ${rawLine.length} characters wide, requiring horizontal scrolling to read.`,
          technicalExplanation: `Line length (${rawLine.length}) exceeds 130-char readability limit.`,
          whyItMatters: 'Long lines hide nested conditions and make side-by-side code reviews harder.',
          howToFix: 'Wrap long calls or extract intermediate variables for clarity.',
          snippet: trimmed.slice(0, 100) + '...',
        })
      );
    }

    // Language-specific rules from data table
    for (const rule of LANGUAGE_RULES) {
      if (!rule.langs.includes(language)) continue;
      const targetText = rule.matchRaw ? rawLine : trimmed;
      if (!rule.pattern.test(targetText)) continue;
      if (rule.condition && !rule.condition(targetText, code)) continue;

      issues.push(
        makeIssue({
          ruleId: rule.ruleId,
          category: rule.category,
          severity: rule.severity,
          line: lineNum,
          title: rule.title,
          simpleExplanation: rule.simple(lineNum),
          technicalExplanation: rule.tech,
          whyItMatters: rule.why,
          howToFix: rule.fix,
          snippet: trimmed,
          autoFixable: Boolean(rule.autoFix),
        })
      );

      if (
        rule.autoFix &&
        (!targetFix || (targetFix.ruleId === rule.ruleId && targetFix.line === lineNum))
      ) {
        const nextLine = rule.autoFix(outLines[idx]);
        if (nextLine !== outLines[idx]) {
          outLines[idx] = nextLine;
          appliedFixes.push(rule.fixMessage(lineNum));
        }
      }
    }
  });

  // Trailing whitespace cleanup only when requested or alongside other fixes
  if (appliedFixes.length === 0 && !targetFix && lines.some((l) => /[ \t]+$/.test(l))) {
    // Only suggest cleanup if actual code has trailing spaces
    const cleaned = outLines.map((l) => l.replace(/[ \t]+$/, ''));
    if (cleaned.join('\n') !== outLines.join('\n')) {
      for (let i = 0; i < outLines.length; i += 1) {
        outLines[i] = cleaned[i];
      }
      appliedFixes.push(`Cleaned trailing whitespace (${commentPrefix} formatting polish).`);
    }
  }

  const improvedCode = outLines.join('\n');
  return {
    issues,
    metrics: {
      lines: lines.length,
      nonEmptyLines: lines.filter((l) => l.trim().length > 0).length,
      functions: 0,
      classes: 0,
      maxNesting: 0,
    },
    improvedCode,
    appliedFixes,
  };
}
