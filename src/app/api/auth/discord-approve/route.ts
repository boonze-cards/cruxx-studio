import { decideLoginRequest, editWebhookMessage, getLoginRequest } from "@/lib/discordAuth";

/**
 * GET — the link the admin clicks inside the Discord channel message.
 * Flips the pending request one-time (approved/denied) and renders a tiny
 * confirmation page so the admin can see the action landed.
 *
 * Opened from anywhere — the URL only carries a state token, never a session.
 */

function page(title: string, lines: string[], ok: boolean): string {
  const color = ok ? "#3ddc84" : "#ef4444";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>
  body { margin:0; min-height:100vh; display:grid; place-items:center;
         background:#0a0b10; color:#e8e8ea; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
  .card { max-width:30rem; margin:2rem; padding:2rem; border:1px solid #23252d;
          border-radius:1rem; background:#101218; text-align:center; }
  h1 { font-size:1.2rem; letter-spacing:.02em; margin:0 0 .5rem; color:${color}; }
  p { margin:.35rem 0; font-size:.85rem; color:#9aa0ab; }
  .code { font-weight:700; color:#e8e8ea; }
</style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    ${lines.map((line) => `<p>${line}</p>`).join("\n    ")}
  </div>
</body>
</html>`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const action = url.searchParams.get("action") ?? "";

  if (action !== "approve" && action !== "deny") {
    return new Response(
      page("Invalid action", ["No changes were made."], false),
      { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 400 }
    );
  }

  const row = await getLoginRequest(token);
  if (!row) {
    return new Response(
      page("Request not found", ["It may have already been cleaned up. Start a new request from the login page."], false),
      { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 404 }
    );
  }
  if (row.status !== "pending" || row.expires_at <= Date.now()) {
    return new Response(
      page(
        row.status === "approved" ? "Already used" : row.status === "denied" ? "Already denied" : "Expired",
        [`Request \`${row.code}\` is no longer pending — nothing was changed.`],
        false
      ),
      { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 410 }
    );
  }

  const decided = await decideLoginRequest(token, action === "approve" ? "approved" : "denied");
  if (!decided) {
    return new Response(
      page("Race lost", ["Someone else already decided this request just now."], false),
      { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 409 }
    );
  }

  if (row.message_id) {
    await editWebhookMessage(
      row.message_id,
      action === "approve"
        ? "🔓 Studio access — authorized"
        : "⛔ Studio access — denied"
    );
  }

  return new Response(
    page(
      action === "approve"
        ? "🔓 Access authorized"
        : "⛔ Access denied",
      [
        `Request <span class="code">${row.code}</span> was ${action === "approve" ? "approved" : "denied"}.`,
        "The login page will pick this up within a couple of seconds.",
        "You can close this tab.",
      ],
      action === "approve"
    ),
    { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 200 }
  );
}
