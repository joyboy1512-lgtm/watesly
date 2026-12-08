import { useTranslation } from "react-i18next";
import type { CampaignSummary } from "./campaignAnalytics";
import { CIcon, type CampaignIconName } from "./CampaignIcons";
import { formatNumber, formatRate } from "./campaignUi";

type Kpi = {
  id: string;
  tone: "teal" | "cyan" | "purple" | "green" | "blue" | "reply";
  icon: CampaignIconName;
  label: string;
  value: string;
  hint?: string;
  tip: string;
  onClick?: () => void;
  muted?: boolean;
};

export default function CampaignKpiCards({
  summary,
  loading,
  error,
  onRetry,
  onShowAll
}: {
  summary?: CampaignSummary;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onShowAll: () => void;
}) {
  const { t } = useTranslation();
  const k = (key: string, opts?: Record<string, unknown>) => t(`campaignsUi.kpi.${key}`, opts);

  if (loading && !summary) {
    return (
      <section className="cmp-kpis" aria-busy="true">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="cmp-kpi cmp-skeleton-card">
            <span className="cmp-skel cmp-skel-icon" />
            <span className="cmp-skel cmp-skel-line" />
            <span className="cmp-skel cmp-skel-value" />
          </div>
        ))}
      </section>
    );
  }

  if (error && !summary) {
    return (
      <section className="cmp-kpis cmp-kpis-error">
        <div className="cmp-inline-error">
          <CIcon name="alert" size={16} />
          <span>{t("campaignsUi.table.error")}</span>
          <button type="button" className="cmp-link-button" onClick={onRetry}>
            {t("campaignsUi.table.retry")}
          </button>
        </div>
      </section>
    );
  }

  const s = summary;
  const cards: Kpi[] = [
    {
      id: "campaigns",
      tone: "teal",
      icon: "megaphone",
      label: k("totalCampaigns"),
      value: formatNumber(s?.campaigns),
      tip: k("tipCampaigns"),
      onClick: onShowAll
    },
    {
      id: "recipients",
      tone: "cyan",
      icon: "users",
      label: k("totalRecipients"),
      value: formatNumber(s?.recipients),
      hint: s ? k("uniqueContacts", { value: formatNumber(s.unique_contacts) }) : undefined,
      tip: k("tipRecipients", { value: formatNumber(s?.unique_contacts) }),
      onClick: onShowAll
    },
    {
      id: "sent",
      tone: "purple",
      icon: "send",
      label: k("messagesSent"),
      value: formatNumber(s?.sent),
      hint: s && s.failed ? k("failedCount", { value: formatNumber(s.failed) }) : undefined,
      tip: k("tipSent"),
      onClick: onShowAll
    },
    {
      id: "delivery",
      tone: "green",
      icon: "check",
      label: k("deliveryRate"),
      value: formatRate(s?.delivery_rate),
      hint: s ? (s.delivery_rate === null ? k("noDenominator") : k("ofSent", { value: formatNumber(s.delivered) })) : undefined,
      tip: k("tipDelivery"),
      onClick: onShowAll
    },
    {
      id: "read",
      tone: "blue",
      icon: "checks",
      label: k("readRate"),
      value: formatRate(s?.read_rate),
      hint: s ? (s.read_rate === null ? k("noDenominator") : k("ofDelivered", { value: formatNumber(s.read) })) : undefined,
      tip: k("tipRead"),
      onClick: onShowAll
    },
    {
      id: "reply",
      tone: "reply",
      icon: "reply",
      label: k("replyRate"),
      value: "—",
      hint: k("notAvailable"),
      tip: k("tipReply"),
      muted: true
    }
  ];

  return (
    <section className="cmp-kpis">
      {cards.map((card) => {
        const content = (
          <>
            <span className={`cmp-kpi-icon tone-${card.tone}`}>
              <CIcon name={card.icon} size={20} />
            </span>
            <span className="cmp-kpi-text">
              <span className="cmp-kpi-label">
                {card.label}
                <span className="cmp-tip" data-tip={card.tip} tabIndex={0} aria-label={card.tip}>
                  <CIcon name="info" size={13} />
                </span>
              </span>
              <strong className={`cmp-kpi-value tone-${card.tone}${card.muted ? " is-muted" : ""}`}>{card.value}</strong>
              {card.hint && <small className="cmp-kpi-hint">{card.hint}</small>}
            </span>
          </>
        );
        return card.onClick ? (
          <button key={card.id} type="button" className="cmp-kpi" onClick={card.onClick}>
            {content}
          </button>
        ) : (
          <div key={card.id} className="cmp-kpi is-static">
            {content}
          </div>
        );
      })}
    </section>
  );
}
