import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import type { MessagePreview } from "./campaignAnalytics";
import { CIcon } from "./CampaignIcons";
import { formatDateTime } from "./campaignUi";

const LINK_RE = /(https?:\/\/[^\s]+)/g;

/** WhatsApp formatting (*bold*, _italic_, ~strike~) rendered as text nodes only — never as HTML. */
function formatWhatsApp(text: string) {
  const parts: (string | ReactElement)[] = [];
  const re = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = re.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const token = match[0];
    const inner = token.slice(1, -1);
    if (token[0] === "*") parts.push(<strong key={key++}>{inner}</strong>);
    else if (token[0] === "_") parts.push(<em key={key++}>{inner}</em>);
    else parts.push(<s key={key++}>{inner}</s>);
    last = match.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.flatMap((part, index) =>
    typeof part === "string"
      ? part.split(LINK_RE).map((piece, i) => (/^https?:\/\//.test(piece) ? <span key={`${index}-${i}`} className="cmp-wa-link">{piece}</span> : piece))
      : [part]
  );
}

export function WhatsAppBubble({ preview, timeZone, compact }: { preview: MessagePreview; timeZone?: string; compact?: boolean }) {
  const { t } = useTranslation();
  const rendered = preview.rendered;
  if (!rendered) return <p className="cmp-empty-inline">{t("campaignsUi.message.unavailable")}</p>;
  const header = rendered.header;
  return (
    <div className={`cmp-wa-screen${compact ? " is-compact" : ""}`}>
      <div className="cmp-wa-bubble" dir="auto">
        {header && header.format !== "TEXT" && (
          <div className="cmp-wa-media">
            {header.media?.link && header.format === "IMAGE" ? (
              <img src={header.media.link} alt="" loading="lazy" referrerPolicy="no-referrer" />
            ) : (
              <span className="cmp-wa-media-placeholder">
                <CIcon name="file" size={22} />
                {header.media?.filename || header.format}
                {!header.media?.link && <small>{t("campaignsUi.message.mediaMissing")}</small>}
              </span>
            )}
          </div>
        )}
        {header?.format === "TEXT" && header.text && <div className="cmp-wa-header">{header.text}</div>}
        {rendered.body && <div className="cmp-wa-body">{formatWhatsApp(rendered.body)}</div>}
        {rendered.footer && <div className="cmp-wa-footer">{rendered.footer}</div>}
        <span className="cmp-wa-time" dir="ltr">
          {preview.sent_at ? formatDateTime(preview.sent_at, timeZone) : ""}
        </span>
        {rendered.buttons.length > 0 && (
          <div className="cmp-wa-buttons">
            {rendered.buttons.map((button, index) => (
              <span key={index} className="cmp-wa-button" aria-disabled="true" title={button.url ?? button.phone_number ?? ""}>
                <CIcon name={button.type === "URL" ? "open" : button.type === "PHONE_NUMBER" ? "user" : "reply"} size={14} />
                {button.text}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function PreviewSourceNote({ preview }: { preview: MessagePreview }) {
  const { t } = useTranslation();
  const m = (key: string, opts?: Record<string, unknown>) => t(`campaignsUi.message.${key}`, opts);
  if (preview.source === "unavailable") return <p className="cmp-note is-gray">{m("unavailable")}</p>;
  if (preview.source === "current_template") return <p className="cmp-note is-amber"><CIcon name="alert" size={14} />{m("currentTemplate")}</p>;
  return (
    <div className="cmp-note-stack">
      <p className="cmp-note is-green">
        <CIcon name="check" size={14} />
        {preview.is_sample && preview.recipient
          ? m("sample", { name: preview.recipient.display_name || preview.recipient.phone })
          : `${m("historical")}${preview.recipient ? ` — ${preview.recipient.display_name || preview.recipient.phone}` : ""}`}
      </p>
      {preview.source === "sent_message_text_only" && <p className="cmp-note is-amber">{m("textOnly")}</p>}
    </div>
  );
}
