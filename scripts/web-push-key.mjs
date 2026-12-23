// 071: 秘密鍵をコマンド引数やログに残さず、ローカル設定か wrangler の標準入力に渡す。
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

function generate() {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { x, y, d } = privateKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.of(4), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);
  return `${point.toString("base64url")}.${d}`;
}

if (process.argv[2] === "--local") {
  const path = fileURLToPath(new URL("../apps/api/.dev.vars", import.meta.url));
  const original = readFileSync(path, "utf8");
  const entries = original.match(/^[ \t]*WEB_PUSH_VAPID[ \t]*=.*$/gm) ?? [];
  if (entries.length > 1 || (entries.length === 1 && !entries[0].trimEnd().endsWith("WEB_PUSH_VAPID="))) {
    throw new Error("通知用の鍵は設定済みです。上書きしません。");
  }
  const line = `WEB_PUSH_VAPID=${generate()}`;
  const updated = entries.length ? original.replace(entries[0], line) : `${original}\n${line}\n`;
  writeFileSync(path, updated, "utf8");
} else if (process.argv[2] === "--pipe" && !process.stdout.isTTY) {
  process.stdout.write(generate());
} else {
  throw new Error("ローカルでは --local を指定してください。鍵は画面に表示できません。");
}
