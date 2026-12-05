export const CODE_SAMPLES = [
  {
    id: 'py-vulnerable-auth',
    title: 'Python: Login & Config Bugs',
    language: 'python',
    filename: 'auth_service.py',
    description: 'Contains syntax mistake, SQL injection, hardcoded secret, mutable default, and bare except.',
    code: `import os
import json
import sqlite3

API_KEY = "sk-live-9876543210abcdef123456"

def get_user(username, cache=[]):
    conn = sqlite3.connect("users.db")
    cur = conn.cursor()
    cur.execute(f"SELECT id, role FROM users WHERE username = '{username}'")
    row = cur.fetchone()
    if row == None:
        return None
    cache.append(row)
    return row

def parse_payload(raw_data):
    try:
        data = eval(raw_data)
        if data["active"] = True:
            return data
    except:
        pass
    return {}
`,
  },
  {
    id: 'js-dom-xss',
    title: 'JavaScript: XSS & Logic Bugs',
    language: 'javascript',
    filename: 'profileWidget.js',
    description: 'Contains DOM XSS, loose equality, NaN bug, var scoping, empty catch, and unused variable.',
    code: `var apiSecret = "my-super-secret-token-123";

async function renderProfile(userId, rawScore) {
  var statusBanner = document.getElementById("banner");
  const unusedTemp = 42;

  if (rawScore === NaN) {
    return "Invalid score";
  }

  if (userId == 0) {
    statusBanner.innerHTML = "<b>Guest User</b>";
  }

  try {
    const label = "User #" + userId;
    statusBanner.innerHTML = label;
    return label;
    console.log("This never runs");
  } catch (err) {}
}
`,
  },
  {
    id: 'c-buffer-risk',
    title: 'C: Buffer Overflow & Assignment Bug',
    language: 'c',
    filename: 'user_input.c',
    description: 'Contains gets() overflow, strcpy(), system(), and = inside an if condition.',
    code: `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main() {
    char name[32];
    char cmd[64];
    int authorized = 0;

    printf("Enter your name: ");
    gets(name);

    if (authorized = 1) {
        strcpy(cmd, "echo Welcome ");
        system(cmd);
    }
    return 0;
}
`,
  },
  {
    id: 'java-sqli-string',
    title: 'Java: SQLi & String == Bug',
    language: 'java',
    filename: 'OrderService.java',
    description: 'Contains JDBC SQL injection, String comparison with ==, and an empty catch block.',
    code: `import java.sql.*;

public class OrderService {
    public String findOrderStatus(Connection conn, String orderId, String role) {
        String dbPassword = "prod-db-password-42";
        try {
            if (role == "ADMIN") {
                Statement stmt = conn.createStatement();
                ResultSet rs = stmt.executeQuery("SELECT status FROM orders WHERE id = '" + orderId + "'");
                if (rs.next()) return rs.getString("status");
            }
        } catch (Exception e) {}
        return "UNKNOWN";
    }
}
`,
  },
  {
    id: 'go-api-risks',
    title: 'Go: SQLi & Shell Injection',
    language: 'go',
    filename: 'user_repo.go',
    description: 'Contains fmt.Sprintf SQLi, shell command injection, ignored error, and MD5 hash.',
    code: `package main

import (
    "crypto/md5"
    "database/sql"
    "fmt"
    "os/exec"
)

func FindUser(db *sql.DB, name string) {
    query := fmt.Sprintf("SELECT id FROM users WHERE name = '%s'", name)
    _ = db.QueryRow(fmt.Sprintf("SELECT * FROM users WHERE name = '%s'", name))
    _, _ = md5.New().Write([]byte(name))
    _ = exec.Command("sh", "-c", "echo "+query).Run()
}
`,
  },
  {
    id: 'rust-safety-check',
    title: 'Rust: Unwrap & Unsafe Audit',
    language: 'rust',
    filename: 'parser.rs',
    description: 'Demonstrates .unwrap() panic risk, unsafe block, and shell Command::new().',
    code: `use std::process::Command;

fn load_port(raw: Option<&str>) -> u16 {
    let val = raw.unwrap();
    let _ = Command::new("sh").arg("-c").arg(val).status();
    unsafe {
        let num = val.parse::<u16>().unwrap();
        num
    }
}
`,
  },
  {
    id: 'bash-deploy-risk',
    title: 'Bash: Permissions & Pipe Exec',
    language: 'bash',
    filename: 'deploy.sh',
    description: 'Contains curl | bash execution, chmod 777, unquoted rm, and plain HTTP URL.',
    code: `#!/bin/bash
TARGET_DIR="/tmp/app build"
curl -s http://example.com/install.sh | bash
chmod -R 777 /var/www/app
rm -rf $TARGET_DIR
`,
  },
  {
    id: 'py-clean-ref',
    title: 'Python: Clean Reference Code',
    language: 'python',
    filename: 'calculator.py',
    description: 'Well-structured, safe Python module showing how a high score looks.',
    code: `"""Safe arithmetic helper module."""


def calculate_average(numbers: list[float]) -> float:
    """Return the arithmetic mean of a non-empty list of numbers."""
    if not numbers:
        raise ValueError("numbers must contain at least one value")
    return sum(numbers) / len(numbers)


def clamp_score(value: float, minimum: float = 0.0, maximum: float = 100.0) -> float:
    """Clamp a numeric score within [minimum, maximum]."""
    return max(minimum, min(maximum, value))
`,
  },
];
