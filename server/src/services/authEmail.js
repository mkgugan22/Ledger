// Transactional email for sign-up verification and password reset.
//
// Two providers are supported. Brevo is preferred when both are configured:
//   - Brevo:   BREVO_API_KEY + AUTH_EMAIL_FROM
//   - EmailJS: EMAILJS_SERVICE_ID + EMAILJS_TEMPLATE_ID + EMAILJS_PUBLIC_KEY
//              + EMAILJS_PRIVATE_KEY (the account must have "Allow EmailJS API
//              for non-browser applications" switched on)
const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";
const EMAILJS_ENDPOINT = "https://api.emailjs.com/api/v1.0/email/send";

const isBrevoConfigured = () => Boolean(process.env.BREVO_API_KEY && process.env.AUTH_EMAIL_FROM);
const isEmailJsConfigured = () => Boolean(
  process.env.EMAILJS_SERVICE_ID &&
  process.env.EMAILJS_TEMPLATE_ID &&
  process.env.EMAILJS_PUBLIC_KEY &&
  process.env.EMAILJS_PRIVATE_KEY,
);

export function isAuthEmailConfigured() {
  return isBrevoConfigured() || isEmailJsConfigured();
}

export function getAuthEmailProvider() {
  if (isBrevoConfigured()) return "brevo";
  if (isEmailJsConfigured()) return "emailjs";
  return null;
}

export function buildAuthActionUrl(action, token) {
  const configuredUrl = process.env.AUTH_PUBLIC_URL || (process.env.CLIENT_ORIGIN || "").split(",")[0];
  if (!configuredUrl) throw new Error("AUTH_PUBLIC_URL or CLIENT_ORIGIN must be configured.");
  const baseUrl = configuredUrl.trim().replace(/\/+$/, "");
  return baseUrl + "/login?" + action + "=" + encodeURIComponent(token);
}

function getSender() {
  const configuredSender = (process.env.AUTH_EMAIL_FROM || "").trim();
  const namedSender = configuredSender.match(/^(.*?)\s*<([^<>]+)>$/);
  if (namedSender) {
    return { name: namedSender[1].trim() || "Ledger", email: namedSender[2].trim() };
  }
  return { email: configuredSender };
}

export function escapeEmailHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

// One branded layout for every authentication email. Returns both an HTML body
// and a plain-text alternative (plain text also improves spam scoring and is
// what the link-copy fallback in the email shows).
export function renderAuthEmail({ name, heading, intro, buttonLabel, url, footnote }) {
  const safeName = escapeEmailHtml(name || "there");
  const safeUrl = escapeEmailHtml(url);
  const html =
    '<!doctype html><html><body style="margin:0;padding:0;background:#f7f2e4;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f2e4;padding:32px 12px;">' +
    '<tr><td align="center">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #d8cca8;border-radius:14px;overflow:hidden;font-family:Helvetica,Arial,sans-serif;color:#20291f;">' +
    '<tr><td style="background:#122420;padding:20px 28px;color:#f7f2e4;font-size:20px;font-weight:700;letter-spacing:.3px;">Ledger</td></tr>' +
    '<tr><td style="padding:28px;">' +
    '<h1 style="margin:0 0 12px;font-size:20px;color:#122420;">' + escapeEmailHtml(heading) + "</h1>" +
    '<p style="margin:0 0 8px;font-size:15px;line-height:1.55;">Hello ' + safeName + ",</p>" +
    '<p style="margin:0 0 22px;font-size:15px;line-height:1.55;">' + escapeEmailHtml(intro) + "</p>" +
    '<p style="margin:0 0 22px;"><a href="' + safeUrl + '" style="display:inline-block;background:#b8912f;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 26px;border-radius:8px;">' + escapeEmailHtml(buttonLabel) + "</a></p>" +
    '<p style="margin:0 0 6px;font-size:12px;color:#5b6355;">Button not working? Copy this link into your browser:</p>' +
    '<p style="margin:0 0 22px;font-size:12px;word-break:break-all;"><a href="' + safeUrl + '" style="color:#7f631b;">' + safeUrl + "</a></p>" +
    '<p style="margin:0;font-size:12px;line-height:1.5;color:#5b6355;">' + escapeEmailHtml(footnote) + "</p>" +
    "</td></tr></table></td></tr></table></body></html>";
  const text = [
    "Hello " + (name || "there") + ",",
    "",
    intro,
    "",
    buttonLabel + ": " + url,
    "",
    footnote,
  ].join("\n");
  return { html, text };
}

function emailError(message, cause) {
  const wrapped = new Error(message, { cause });
  wrapped.status = 503;
  wrapped.expose = true;
  return wrapped;
}

async function postJson(url, { headers, body }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    return await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function sendWithBrevo({ to, subject, html, text }) {
  const response = await postJson(BREVO_ENDPOINT, {
    headers: { "api-key": process.env.BREVO_API_KEY },
    body: { sender: getSender(), to: [{ email: to }], subject, htmlContent: html, textContent: text },
  });
  // Provider response bodies may contain account/configuration details, so only
  // the status code is surfaced to logs.
  if (!response.ok) throw Object.assign(new Error("Transactional email provider rejected the message."), { providerStatus: response.status });
}

async function sendWithEmailJs({ to, toName, subject, html, text, actionUrl }) {
  const response = await postJson(EMAILJS_ENDPOINT, {
    body: {
      service_id: process.env.EMAILJS_SERVICE_ID,
      template_id: process.env.EMAILJS_TEMPLATE_ID,
      user_id: process.env.EMAILJS_PUBLIC_KEY,
      accessToken: process.env.EMAILJS_PRIVATE_KEY,
      // EmailJS fills the variables its dashboard template uses. Several common
      // names are sent so an existing template keeps working; the template needs
      // at least {{to_email}} as the recipient and one of {{reset_link}} /
      // {{action_url}} / {{message_html}} in its body.
      template_params: {
        to_email: to,
        email: to,
        to_name: toName || "there",
        name: toName || "there",
        subject,
        message: text,
        message_html: html,
        action_url: actionUrl || "",
        reset_link: actionUrl || "",
        link: actionUrl || "",
        from_name: "Ledger",
      },
    },
  });
  if (!response.ok) throw Object.assign(new Error("Transactional email provider rejected the message."), { providerStatus: response.status });
}

export async function sendAuthEmail({ to, toName, subject, html, text, actionUrl }) {
  const provider = getAuthEmailProvider();
  if (!provider) {
    const error = new Error("Authentication email delivery is not configured.");
    error.status = 503;
    error.expose = true;
    throw error;
  }
  try {
    if (provider === "brevo") await sendWithBrevo({ to, subject, html, text });
    else await sendWithEmailJs({ to, toName, subject, html, text, actionUrl });
    return true;
  } catch (error) {
    const wrapped = emailError("Authentication email could not be sent.", error);
    wrapped.provider = provider;
    wrapped.providerStatus = error.providerStatus;
    throw wrapped;
  }
}

// A log line that is useful for diagnosing delivery problems without exposing
// keys, recipients or provider response bodies.
export function describeEmailFailure(error) {
  return {
    provider: error?.provider || getAuthEmailProvider() || "none",
    providerStatus: error?.providerStatus ?? null,
    reason: error?.cause?.name === "AbortError" ? "timeout" : error?.cause?.message || error?.message,
  };
}
