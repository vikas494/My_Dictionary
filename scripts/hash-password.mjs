import crypto from "node:crypto";
import readline from "node:readline";

const SCRYPT_PARAMS = {
  N: 16384,
  r: 8,
  p: 1,
  keylen: 64,
};

function generateHash(password) {
  const salt = crypto.randomBytes(16);
  const derivedKey = crypto.scryptSync(password, salt, SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });
  return `scrypt$${salt.toString("hex")}$${derivedKey.toString("hex")}`;
}

function generateSecret() {
  return crypto.randomBytes(32).toString("base64url");
}

function promptPassword() {
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: process.stdin.isTTY,
    });

    if (process.stdin.isTTY) {
      const originalWrite = rl._writeToOutput;
      rl.stdoutMuted = false;
      rl._writeToOutput = function (stringToWrite) {
        if (rl.stdoutMuted) {
          if (stringToWrite === "\r\n" || stringToWrite === "\n" || stringToWrite === "\r") {
            originalWrite.call(this, stringToWrite);
          } else {
            originalWrite.call(this, "*");
          }
        } else {
          originalWrite.call(this, stringToWrite);
        }
      };

      rl.question("Enter your Lexicon master password (hidden): ", (answer) => {
        rl.close();
        process.stdout.write("\n");
        resolve(answer);
      });
      rl.stdoutMuted = true;
    } else {
      let data = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk) => {
        data += chunk;
      });
      process.stdin.on("end", () => {
        rl.close();
        resolve(data.replace(/\r?\n$/, ""));
      });
      process.stdin.on("error", reject);
    }
  });
}

async function main() {
  const argPassword = process.argv[2];
  const password = argPassword ?? (await promptPassword());

  if (!password || password.length < 8) {
    console.error(
      "Error: Password must be at least 8 characters long for strong security."
    );
    process.exit(1);
  }

  const hash = generateHash(password);
  const authSecret = generateSecret();

  console.log("\nAdd these values to your .env.local and Vercel Environment Variables:\n");
  console.log(`APP_PASSWORD_HASH="${hash}"`);
  console.log(`AUTH_SECRET="${authSecret}"`);
  console.log(
    "\nKeep these values private. Never commit them to Git or share them publicly."
  );
}

main().catch((err) => {
  console.error("Failed to generate credentials:", err);
  process.exit(1);
});
