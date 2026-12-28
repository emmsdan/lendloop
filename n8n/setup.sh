#!/bin/sh
# Loads the credentials and workflows into n8n. Safe to run again: everything
# has a fixed id, so a second run updates instead of duplicating.
set -eu

# Secrets go straight from the environment into n8n's encrypted store. The
# plain file lives only inside this short-lived container.
umask 077
node -e '
const secret = (id, name, hmacSecret) => ({ id, name, type: "crypto", data: { hmacSecret } });
console.log(JSON.stringify([
  secret("lendloopVerify01", "LendLoop: verify Convex events", process.env.CONVEX_TO_N8N_SECRET),
  secret("lendloopSign0001", "LendLoop: sign Convex requests", process.env.N8N_TO_CONVEX_SECRET),
  {
    id: "lendloopSmtp0001", name: "LendLoop: SMTP", type: "smtp",
    data: { host: "mailpit", port: 1025, secure: false, disableStartTls: true, user: "", password: "" },
  },
]));
' > /tmp/credentials.json
n8n import:credentials --input=/tmp/credentials.json
rm /tmp/credentials.json

n8n import:workflow --separate --input=/setup/workflows
for id in lendloopErrors01 lendloopRequest1 lendloopNotify01 lendloopOverdue1; do
  n8n publish:workflow --id="$id"
done
