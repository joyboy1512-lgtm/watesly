import { FormEvent, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, formatApiError } from "../lib/api";
import { hasNavPermission } from "../lib/navPermissions";
import { toastStore } from "../stores/toast";
import { CIcon } from "../components/campaigns/CampaignIcons";
import "../components/campaigns/campaigns.css";
import {
  CHANNEL_TYPE_OPTIONS,
  type BasicChannel,
  type ChannelRow,
  type ChannelUsageBoard,
  channelSetupState,
  channelTypeHint,
  channelsForBranch,
  formatChannelStatus,
  formatChannelType,
  formatMacBalance,
  formatMacCycleMonth,
  macBalanceClass,
  mergeChannelRows
} from "../lib/channelHelpers";
import { formatWhatsAppStatus, whatsappStatusBadgeClass } from "../lib/teamHelpers";

type Organization = { id: string; name: string };
type CatalogStep = "list" | "catalog" | "form";

const CATALOG = [
  { type: "whatsapp", group: "business", badge: "popular", title: "واتساب للأعمال", detail: "اربط رقم واتساب عبر منصة الأعمال لخدمة عملائك من واتسلي.", action: "ربط" },
  { type: "tiktok", group: "business", badge: "beta", title: "تيك توك", detail: "اربط رسائل تيك توك للأعمال ليتواصل عملاؤك معك من الوارد.", action: "ربط" },
  { type: "messenger", group: "business", badge: "popular", title: "ماسنجر", detail: "اربط صفحة فيسبوك لإدارة رسائلها من صندوق وارد واتسلي.", action: "ربط" },
  { type: "instagram", group: "business", badge: "", title: "إنستغرام", detail: "اربط حساب النشاط التجاري لاستقبال الرسائل الخاصة والرد عليها من الوارد.", action: "ربط" },
  { type: "telegram", group: "business", badge: "", title: "تيليجرام", detail: "اربط بوت تيليجرام ليصل الدعم الفوري إلى صندوق الوارد.", action: "ربط" },
  { type: "viber", group: "business", badge: "", title: "فايبر", detail: "اربط بوت فايبر لتمكين دعم العملاء والرد عليهم من واتسلي.", action: "ربط" },
  { type: "line", group: "business", badge: "", title: "LINE", detail: "اربط حساب LINE الرسمي للرد على عملائك في الوقت المناسب.", action: "ربط" },
  { type: "wechat", group: "business", badge: "", title: "وي تشات", detail: "اربط حساب خدمة وي تشات لاستقبال رسائل العملاء والرد عليها.", action: "ربط" },
  { type: "web_chat", group: "live", badge: "", title: "دردشة الموقع", detail: "أضف نافذة محادثة إلى موقعك ليستطيع الزائر مراسلتك مباشرة.", action: "ربط" }
] as const;

const MESSAGING_TYPES = new Set(["telegram", "tiktok", "viber", "line", "wechat"]);

const CATALOG_FILTERS = [
  { id: "all", label: "الكل" },
  { id: "business", label: "رسائل الأعمال" },
  { id: "calls", label: "المكالمات" },
  { id: "sms", label: "الرسائل القصيرة" },
  { id: "email", label: "البريد" },
  { id: "live", label: "الدردشة المباشرة" }
] as const;

const MARK_PATH = {
  whatsapp: "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z",
  tiktok: "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z",
  messenger: "M.001 11.639C.001 4.949 5.241 0 12.001 0S24 4.95 24 11.639c0 6.689-5.24 11.638-12 11.638-1.21 0-2.38-.16-3.47-.46a.96.96 0 00-.64.05l-2.39 1.05a.96.96 0 01-1.35-.85l-.07-2.14a.97.97 0 00-.32-.68A11.389 11.389 0 01.002 11.64zm8.32-2.19l-3.52 5.6c-.35.53.32 1.139.82.75l3.79-2.87c.26-.2.6-.2.87 0l2.8 2.1c.84.63 2.04.4 2.6-.48l3.52-5.6c.35-.53-.32-1.13-.82-.75l-3.79 2.87c-.25.2-.6.2-.86 0l-2.8-2.1a1.8 1.8 0 00-2.61.48z",
  instagram: "M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077",
  telegram: "M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z",
  viber: "M11.4 0C9.473.028 5.333.344 3.02 2.467 1.302 4.187.696 6.7.633 9.817.57 12.933.488 18.776 6.12 20.36h.003l-.004 2.416s-.037.977.61 1.177c.777.242 1.234-.5 1.98-1.302.407-.44.972-1.084 1.397-1.58 3.85.326 6.812-.416 7.15-.525.776-.252 5.176-.816 5.892-6.657.74-6.02-.36-9.83-2.34-11.546-.596-.55-3.006-2.3-8.375-2.323 0 0-.395-.025-1.037-.017zm.058 1.693c.545-.004.88.017.88.017 4.542.02 6.717 1.388 7.222 1.846 1.675 1.435 2.53 4.868 1.906 9.897v.002c-.604 4.878-4.174 5.184-4.832 5.395-.28.09-2.882.737-6.153.524 0 0-2.436 2.94-3.197 3.704-.12.12-.26.167-.352.144-.13-.033-.166-.188-.165-.414l.02-4.018c-4.762-1.32-4.485-6.292-4.43-8.895.054-2.604.543-4.738 1.996-6.173 1.96-1.773 5.474-2.018 7.11-2.03zm.38 2.602c-.167 0-.303.135-.304.302 0 .167.133.303.3.305 1.624.01 2.946.537 4.028 1.592 1.073 1.046 1.62 2.468 1.633 4.334.002.167.14.3.307.3.166-.002.3-.138.3-.304-.014-1.984-.618-3.596-1.816-4.764-1.19-1.16-2.692-1.753-4.447-1.765zm-3.96.695c-.19-.032-.4.005-.616.117l-.01.002c-.43.247-.816.562-1.146.932-.002.004-.006.004-.008.008-.267.323-.42.638-.46.948-.008.046-.01.093-.007.14 0 .136.022.27.065.4l.013.01c.135.48.473 1.276 1.205 2.604.42.768.903 1.5 1.446 2.186.27.344.56.673.87.984l.132.132c.31.308.64.6.984.87.686.543 1.418 1.027 2.186 1.447 1.328.733 2.126 1.07 2.604 1.206l.01.014c.13.042.265.064.402.063.046.002.092 0 .138-.008.31-.036.627-.19.948-.46.004 0 .003-.002.008-.005.37-.33.683-.72.93-1.148l.003-.01c.225-.432.15-.842-.18-1.12-.004 0-.698-.58-1.037-.83-.36-.255-.73-.492-1.113-.71-.51-.285-1.032-.106-1.248.174l-.447.564c-.23.283-.657.246-.657.246-3.12-.796-3.955-3.955-3.955-3.955s-.037-.426.248-.656l.563-.448c.277-.215.456-.737.17-1.248-.217-.383-.454-.756-.71-1.115-.25-.34-.826-1.033-.83-1.035-.137-.165-.31-.265-.502-.297zm4.49.88c-.158.002-.29.124-.3.282-.01.167.115.312.282.324 1.16.085 2.017.466 2.645 1.15.63.688.93 1.524.906 2.57-.002.168.13.306.3.31.166.003.305-.13.31-.297.025-1.175-.334-2.193-1.067-2.994-.74-.81-1.777-1.253-3.05-1.346h-.024zm.463 1.63c-.16.002-.29.127-.3.287-.008.167.12.31.288.32.523.028.875.175 1.113.422.24.245.388.62.416 1.164.01.167.15.295.318.287.167-.008.295-.15.287-.317-.03-.644-.215-1.178-.58-1.557-.367-.378-.893-.574-1.52-.607h-.018z",
  line: "M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63h2.386c.346 0 .627.285.627.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63.346 0 .628.285.628.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.282.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314",
  wechat: "M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z"
} as const;

function CatalogMark({ type }: { type: (typeof CATALOG)[number]["type"] }) {
  const common = { width: 40, height: 40, viewBox: "0 0 24 24", "aria-hidden": true as const };
  if (type === "whatsapp") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="12" fill="#25D366" />
        <path fill="#fff" transform="translate(2.6 2.6) scale(0.783)" d={MARK_PATH.whatsapp} />
      </svg>
    );
  }
  if (type === "tiktok") {
    return (
      <svg {...common} viewBox="-1.2 -0.8 26.4 26.4">
        <path fill="#25F4EE" transform="translate(-0.7 0.55)" d={MARK_PATH.tiktok} />
        <path fill="#FE2C55" transform="translate(0.7 -0.45)" d={MARK_PATH.tiktok} />
        <path fill="#111" d={MARK_PATH.tiktok} />
      </svg>
    );
  }
  if (type === "instagram") {
    return (
      <svg {...common}>
        <defs>
          <radialGradient id="ch-ig" cx="30%" cy="107%" r="150%">
            <stop offset="0" stopColor="#feda75" />
            <stop offset="0.25" stopColor="#fa7e1e" />
            <stop offset="0.5" stopColor="#d62976" />
            <stop offset="0.75" stopColor="#962fbf" />
            <stop offset="1" stopColor="#4f5bd5" />
          </radialGradient>
        </defs>
        <rect width="24" height="24" rx="6" fill="url(#ch-ig)" />
        <path fill="#fff" transform="translate(2.2 2.2) scale(0.816)" d={MARK_PATH.instagram} />
      </svg>
    );
  }
  if (type === "web_chat") {
    return (
      <svg {...common}>
        <rect width="24" height="24" rx="8" fill="#128c7e" />
        <path fill="#fff" d="M6 7.2h12v7.2H10.2L7 17v-2.6H6V7.2Z" />
      </svg>
    );
  }
  const fill = type === "messenger" ? "#0084FF" : type === "telegram" ? "#2AABEE" : type === "viber" ? "#7360F2" : type === "line" ? "#06C755" : "#07C160";
  const path = type === "messenger" ? MARK_PATH.messenger : type === "telegram" ? MARK_PATH.telegram : type === "viber" ? MARK_PATH.viber : type === "line" ? MARK_PATH.line : MARK_PATH.wechat;
  return (
    <svg {...common}>
      <path fill={fill} d={path} />
    </svg>
  );
}

function statusTone(status: string) {
  if (status === "active") return "green";
  if (status === "pending") return "amber";
  if (status === "suspended") return "red";
  return "gray";
}

function resumeConnect(channel: ChannelRow): { href: string } | { run: "widget" | "messaging" } | null {
  if (channel.channel_type === "whatsapp" && !channel.whatsapp_phone) {
    return { href: `/whatsapp-connect?channel=${channel.channel_id}` };
  }
  if ((channel.channel_type === "instagram" || channel.channel_type === "messenger") && channel.channel_status === "pending") {
    const path = channel.channel_type === "instagram" ? "instagram-connect" : "messenger-connect";
    return { href: `/${path}?channel=${channel.channel_id}` };
  }
  if (channel.channel_type === "web_chat" && channel.channel_status === "pending") return { run: "widget" };
  if (MESSAGING_TYPES.has(channel.channel_type) && channel.channel_status !== "active") return { run: "messaging" };
  return null;
}

export default function ChannelsPage() {
  const client = useQueryClient();
  const [branchFilter, setBranchFilter] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [type, setType] = useState("whatsapp");
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [macFilter, setMacFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const [step, setStep] = useState<CatalogStep>("list");
  const [catalogFilter, setCatalogFilter] = useState<(typeof CATALOG_FILTERS)[number]["id"]>("all");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [createdId, setCreatedId] = useState("");
  const [savedToken, setSavedToken] = useState("");
  const [saved, setSaved] = useState(false);
  const [wabaId, setWabaId] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [displayPhone, setDisplayPhone] = useState("");
  const [verifiedName, setVerifiedName] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [pageId, setPageId] = useState("");
  const [igUserId, setIgUserId] = useState("");
  const [appId, setAppId] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [readinessDetail, setReadinessDetail] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [verifyToken, setVerifyToken] = useState("");

  const profile = useQuery({
    queryKey: ["current-user"],
    queryFn: async () => (await api.get<{ permissions?: string[] }>("/auth/me")).data
  });
  const organizations = useQuery({
    queryKey: ["organizations"],
    queryFn: async () => (await api.get<Organization[]>("/organizations")).data
  });
  const channelsQuery = useQuery({
    queryKey: ["channels"],
    queryFn: async () => (await api.get<BasicChannel[]>("/channels")).data
  });
  const usageBoard = useQuery({
    queryKey: ["channels-usage-board"],
    queryFn: async () => (await api.get<ChannelUsageBoard>("/channels/usage-board")).data,
    retry: 1
  });

  const canManage = hasNavPermission(profile.data?.permissions, "channels.manage");
  const canManageBilling = hasNavPermission(profile.data?.permissions, "billing.manage");

  const orgMap = useMemo(
    () => new Map((organizations.data ?? []).map((item) => [item.id, item.name])),
    [organizations.data]
  );

  const allRows = useMemo(
    () => mergeChannelRows(channelsQuery.data ?? [], usageBoard.data),
    [channelsQuery.data, usageBoard.data]
  );

  const visibleRows = useMemo(
    () => channelsForBranch(allRows, branchFilter),
    [allRows, branchFilter]
  );

  const board = usageBoard.data;
  const typeRows = useMemo(
    () => allRows.filter((item) => item.channel_type === type),
    [allRows, type]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return visibleRows.filter((item) => {
      if (typeFilter && item.channel_type !== typeFilter) return false;
      if (statusFilter && item.channel_status !== statusFilter) return false;
      if (macFilter === "active" && item.mac_count <= 0) return false;
      if (macFilter === "idle" && item.mac_count > 0) return false;
      if (macFilter === "over" && !board?.is_over_mac) return false;
      if (!term) return true;
      const haystack = `${item.channel_name} ${item.channel_type} ${item.external_id ?? ""} ${orgMap.get(item.organization_id) ?? ""} ${item.whatsapp_phone ?? ""}`.toLowerCase();
      return haystack.includes(term);
    });
  }, [visibleRows, search, typeFilter, statusFilter, macFilter, orgMap, board?.is_over_mac]);

  const stats = useMemo(() => {
    return {
      total: visibleRows.length,
      whatsapp: visibleRows.filter((item) => item.channel_type === "whatsapp").length,
      active: visibleRows.filter((item) => item.channel_status === "active").length,
      connected: visibleRows.filter((item) => item.whatsapp_status === "active").length
    };
  }, [visibleRows]);

  const setup = channelSetupState(visibleRows);
  const isLoading = channelsQuery.isLoading || (usageBoard.isLoading && !channelsQuery.data);
  const loadError = channelsQuery.isError && usageBoard.isError;
  const boardPartial = usageBoard.isError && (channelsQuery.data?.length ?? 0) > 0;

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!canManage) {
      toastStore.getState().show("ليس لديك صلاحية إضافة قنوات.", "error");
      return;
    }
    if (type === "whatsapp" && (!wabaId.trim() || !phoneNumberId.trim() || !displayPhone.trim() || !accessToken.trim())) {
      toastStore.getState().show("أكمل بيانات واتساب قبل الحفظ.", "error");
      return;
    }
    if ((type === "instagram" || type === "messenger") && (!pageId.trim() || !accessToken.trim())) {
      toastStore.getState().show("أكمل معرف الصفحة ورمز الوصول قبل الحفظ.", "error");
      return;
    }
    if ((type === "telegram" || type === "viber" || type === "tiktok") && !accessToken.trim()) {
      toastStore.getState().show("أدخل رمز الربط قبل الحفظ.", "error");
      return;
    }
    if (type === "line" && (!accessToken.trim() || !appSecret.trim())) {
      toastStore.getState().show("أدخل رمز قناة LINE وسر القناة.", "error");
      return;
    }
    if (type === "wechat" && (!appId.trim() || !appSecret.trim())) {
      toastStore.getState().show("أدخل معرف تطبيق وي تشات وسرّه.", "error");
      return;
    }
    setCreating(true);
    try {
      let channelId = createdId;
      let token = savedToken;
      if (!channelId) {
        const response = await api.post<BasicChannel>("/channels", {
          organization_id: organizationId,
          type,
          name: name.trim(),
          external_id: null
        });
        channelId = response.data.id;
        token = response.data.external_id ?? "";
        setCreatedId(channelId);
        setSavedToken(token);
      }
      if (type === "whatsapp") {
        await api.post("/whatsapp/accounts", {
          channel_id: channelId,
          waba_id: wabaId.trim(),
          phone_number_id: phoneNumberId.trim(),
          display_phone_number: displayPhone.trim(),
          verified_name: verifiedName.trim() || null,
          access_token: accessToken.trim()
        });
      } else if (type === "instagram") {
        await api.post("/instagram/accounts", {
          channel_id: channelId,
          page_id: pageId.trim(),
          access_token: accessToken.trim(),
          ig_user_id: igUserId.trim() || null
        });
      } else if (type === "messenger") {
        await api.post("/messenger/accounts", {
          channel_id: channelId,
          page_id: pageId.trim(),
          access_token: accessToken.trim()
        });
      } else if (MESSAGING_TYPES.has(type)) {
        const connected = await api.post<{ ready: boolean; readiness_detail: string | null; webhook_url: string; verify_token: string | null }>("/messaging/accounts", {
          channel_id: channelId,
          provider: type,
          access_token: accessToken.trim() || null,
          app_id: appId.trim() || null,
          app_secret: appSecret.trim() || null
        });
        setReadinessDetail(connected.data.readiness_detail ?? "");
        setWebhookUrl(connected.data.webhook_url);
        setVerifyToken(connected.data.verify_token ?? "");
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: ["channels"] }),
        client.invalidateQueries({ queryKey: ["channels-usage-board"] }),
        client.invalidateQueries({ queryKey: ["whatsapp-accounts"] }),
        client.invalidateQueries({ queryKey: ["instagram-accounts"] }),
        client.invalidateQueries({ queryKey: ["messenger-accounts"] })
      ]);
      setSaved(true);
      toastStore.getState().show("تم حفظ القناة.", "success");
    } catch (error) {
      const detail = formatApiError(error);
      const msg =
        detail.includes("CHANNEL_LIMIT") || detail.includes("Channel limit")
          ? "وصلت للحد الأقصى من القنوات في خطتك. ترقِّ خطتك لإضافة المزيد."
          : detail.includes("NO_ACTIVE_SUBSCRIPTION") || detail.includes("subscription")
            ? "يلزم اشتراك نشط لإضافة قناة."
            : detail.includes("INVALID_ORGANIZATION") || detail.includes("Organization")
              ? "الفرع المحدد غير صالح."
              : detail.includes("MISSING_PERMISSION")
                ? "ليس لديك صلاحية إضافة قنوات."
                : detail;
      toastStore.getState().show(msg, "error");
    } finally {
      setCreating(false);
    }
  }

  async function archiveChannel(channel: ChannelRow) {
    if (!canManage) {
      toastStore.getState().show("ليس لديك صلاحية أرشفة القنوات.", "error");
      return;
    }
    const confirmed = window.confirm(
      `أرشفة القناة "${channel.channel_name}"؟\nستختفي من القائمة ويُفصل ربط WhatsApp إن وُجد. المحادثات والسجلات تبقى محفوظة.`
    );
    if (!confirmed) return;
    try {
      await api.post(`/channels/${channel.channel_id}/archive`);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["channels"] }),
        client.invalidateQueries({ queryKey: ["channels-usage-board"] }),
        client.invalidateQueries({ queryKey: ["whatsapp-accounts"] })
      ]);
      toastStore.getState().show("تمت أرشفة القناة.", "success");
    } catch (error) {
      toastStore.getState().show(formatApiError(error) || "تعذر أرشفة القناة.", "error");
    }
  }

  function renderWhatsAppCell(channel: ChannelRow) {
    if (channel.channel_type !== "whatsapp") return <span className="admin-chip admin-chip-muted">—</span>;
    if (!channel.whatsapp_phone) return <span className="admin-chip admin-chip-muted">بانتظار الربط</span>;
    const label = channel.whatsapp_verified_name || channel.whatsapp_phone;
    return (
      <div className="channels-inline-cell">
        <strong dir="ltr">{label}</strong>
        {channel.whatsapp_status && (
          <span className={whatsappStatusBadgeClass(channel.whatsapp_status)}>
            {formatWhatsAppStatus(channel.whatsapp_status)}
          </span>
        )}
      </div>
    );
  }

  function renderMacCell(channel: ChannelRow) {
    if (!board) {
      return <span className="admin-chip admin-chip-muted">{channel.mac_count.toLocaleString("ar")} MAC</span>;
    }
    return (
      <div className="channels-inline-cell">
        <strong>{formatMacBalance(channel.mac_count, channel.included_mac)}</strong>
        <span className={macBalanceClass(channel.is_over_mac, channel.mac_count, channel.included_mac)}>
          {channel.is_over_mac ? `+${channel.over_mac_count.toLocaleString("ar")}` : "ضمن الحصة"}
        </span>
      </div>
    );
  }

  function openForm(nextType: string) {
    setType(nextType);
    setCreatedId("");
    setSavedToken("");
    setSaved(false);
    setWabaId("");
    setPhoneNumberId("");
    setDisplayPhone("");
    setVerifiedName("");
    setAccessToken("");
    setPageId("");
    setIgUserId("");
    setAppId("");
    setAppSecret("");
    setReadinessDetail("");
    setWebhookUrl("");
    setVerifyToken("");
    setName("");
    if (!organizationId && organizations.data?.length === 1) setOrganizationId(organizations.data[0].id);
    setStep("form");
  }

  function activateWidget(channelId: string) {
    void api
      .post<{ widget_token: string }>(`/web-chat/channels/${channelId}/activate`)
      .then((res) => {
        toastStore.getState().show(`رمز الودجت: ${res.data.widget_token}`, "success");
        return client.invalidateQueries({ queryKey: ["channels-usage-board"] });
      })
      .catch((error) => toastStore.getState().show(formatApiError(error), "error"));
  }

  function channelIdentity(channel: ChannelRow) {
    if (channel.channel_type === "whatsapp") return channel.whatsapp_phone || channel.whatsapp_verified_name || "بانتظار الربط";
    if (channel.channel_type === "web_chat") return channel.external_id ? "رمز الودجت محفوظ" : "—";
    return channel.external_id || "—";
  }

  function connectAnother() {
    setCreatedId("");
    setSaved(false);
    setSavedToken("");
    setName("");
    setWabaId("");
    setPhoneNumberId("");
    setDisplayPhone("");
    setVerifiedName("");
    setAccessToken("");
    setPageId("");
    setIgUserId("");
    setAppId("");
    setAppSecret("");
    setReadinessDetail("");
    setWebhookUrl("");
    setVerifyToken("");
  }

  function openExisting(channel: ChannelRow) {
    setType(channel.channel_type);
    setName(channel.channel_name);
    setOrganizationId(channel.organization_id);
    setCreatedId(channel.channel_id);
    setSaved(false);
    setSavedToken("");
    setAccessToken("");
    setAppId("");
    setAppSecret("");
    setReadinessDetail("");
    setWebhookUrl("");
    setVerifyToken("");
    setStep("form");
  }

  const catalogTitle = CATALOG.find((item) => item.type === type)?.title ?? "القناة";

  return (
    <main className="page campaigns-page campaigns-page-dashboard">
      <div className="cmp-dashboard channels-page" dir="rtl">
      <header className="cmp-header">
        <div className="cmp-header-text">
          <h1>{step === "list" ? "قنواتي" : step === "catalog" ? "إضافة قناة" : catalogTitle}</h1>
          <p>
            {step === "list"
              ? "أرقامك وحساباتك المرتبطة وحالة كل واحد منها."
              : step === "catalog"
                ? "أي قناة تريد ربطها؟"
                : "أدخل تفاصيل القناة واحفظها في هذه المرحلة."}
          </p>
        </div>
        <div className="cmp-header-actions">
          {step !== "list" && (
            <button type="button" className="cmp-btn" onClick={() => setStep(step === "form" ? "catalog" : "list")}>
              رجوع
            </button>
          )}
          {step === "list" && canManage && (
            <button type="button" className="cmp-btn cmp-btn-primary" onClick={() => setStep("catalog")}>
              إضافة قناة
            </button>
          )}
          <Link to="/assignments" className="cmp-btn">قواعد التوزيع</Link>
          <Link to="/billing" className="cmp-btn">الفوترة و MAC</Link>
        </div>
      </header>

      {step === "catalog" && canManage && (
        <section className="cmp-list-card ch-catalog" aria-label="كتالوج القنوات">
          <div className="cmp-list-top">
            <div className="ch-catalog-tabs cmp-status-tabs" role="tablist">
              {CATALOG_FILTERS.map((item) => (
                <button key={item.id} type="button" role="tab" aria-selected={catalogFilter === item.id} className={`cmp-status-tab${catalogFilter === item.id ? " is-active" : ""}`} onClick={() => setCatalogFilter(item.id)}>
                  {item.label}
                </button>
              ))}
            </div>
            <label className="cmp-search">
              <CIcon name="search" size={16} />
              <input value={catalogQuery} onChange={(event) => setCatalogQuery(event.target.value)} placeholder="بحث في الكتالوج" aria-label="بحث في الكتالوج" />
            </label>
          </div>
          <h2 className="ch-catalog-group">{CATALOG_FILTERS.find((item) => item.id === catalogFilter)?.label}</h2>
          <div className="ch-catalog-grid">
            {CATALOG.filter((item) => (catalogFilter === "all" || item.group === catalogFilter) && `${item.title} ${item.detail}`.includes(catalogQuery.trim())).map((item) => (
              <article key={item.type} className={`ch-catalog-card is-${item.type}`}>
                <div className="ch-catalog-top">
                  <div>
                    {item.badge === "popular" && <span className="ch-catalog-badge">الأكثر استخدامًا</span>}
                    {item.badge === "beta" && <span className="ch-catalog-badge is-beta">تجريبي</span>}
                    <h3>{item.title}</h3>
                  </div>
                  <CatalogMark type={item.type} />
                </div>
                <p>{item.detail}</p>
                <button type="button" className="cmp-btn cmp-btn-primary ch-catalog-connect" onClick={() => openForm(item.type)}>
                  {item.action}
                </button>
              </article>
            ))}
          </div>
          {CATALOG.filter((item) => (catalogFilter === "all" || item.group === catalogFilter) && `${item.title} ${item.detail}`.includes(catalogQuery.trim())).length === 0 && (
            <p className="ch-catalog-empty">لا توجد قناة في هذا التصنيف.</p>
          )}
        </section>
      )}

      {step === "form" && canManage && (
        <>
        <article className="ch-setup cmp-card">
          {saved ? (
            <div className="ch-setup-done">
              <h2>تم حفظ {catalogTitle}</h2>
              <p>{name} ظهرت في جدول {catalogTitle} بالأسفل.</p>
              {type === "web_chat" && savedToken && <p dir="ltr">رمز الودجت: {savedToken}</p>}
              {readinessDetail && <p>{readinessDetail}</p>}
              {webhookUrl && <p dir="ltr">Webhook: {webhookUrl}</p>}
              {verifyToken && <p dir="ltr">Verify token: {verifyToken}</p>}
              <div className="ch-setup-actions">
                <button type="button" className="cmp-btn cmp-btn-primary" onClick={connectAnother}>ربط قناة أخرى</button>
                <button type="button" className="cmp-btn" onClick={() => setStep("list")}>العودة إلى قنواتي</button>
              </div>
            </div>
          ) : (
            <form className="ch-setup-form" onSubmit={create}>
              <div className="ch-setup-grid">
                <label>
                  <span>الفرع</span>
                  <select value={organizationId} onChange={(e) => setOrganizationId(e.target.value)} required disabled={Boolean(createdId)}>
                    <option value="">اختر الفرع</option>
                    {(organizations.data ?? []).map((org) => (
                      <option key={org.id} value={org.id}>{org.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>اسم القناة</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: Olive O Love – المبيعات" required disabled={Boolean(createdId)} />
                </label>
                {type === "whatsapp" && (
                  <>
                    <label><span>WABA ID</span><input value={wabaId} onChange={(e) => setWabaId(e.target.value)} dir="ltr" required /></label>
                    <label><span>Phone Number ID</span><input value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value)} dir="ltr" required /></label>
                    <label><span>رقم واتساب</span><input value={displayPhone} onChange={(e) => setDisplayPhone(e.target.value)} dir="ltr" required /></label>
                    <label><span>الاسم المعتمد</span><input value={verifiedName} onChange={(e) => setVerifiedName(e.target.value)} /></label>
                  </>
                )}
                {(type === "instagram" || type === "messenger") && (
                  <label><span>معرف الصفحة</span><input value={pageId} onChange={(e) => setPageId(e.target.value)} dir="ltr" required /></label>
                )}
                {type === "instagram" && (
                  <label><span>معرف حساب إنستغرام</span><input value={igUserId} onChange={(e) => setIgUserId(e.target.value)} dir="ltr" placeholder="يُكتشف تلقائيًا إن تُرك فارغًا" /></label>
                )}
                {type === "tiktok" && (
                  <label><span>معرف النشاط التجاري</span><input value={appId} onChange={(e) => setAppId(e.target.value)} dir="ltr" placeholder="مطلوب للرد من الوارد" /></label>
                )}
                {type === "wechat" && (
                  <label><span>معرف التطبيق</span><input value={appId} onChange={(e) => setAppId(e.target.value)} dir="ltr" required /></label>
                )}
                {(type === "line" || type === "wechat") && (
                  <label><span>{type === "line" ? "سر القناة" : "سر التطبيق"}</span><input value={appSecret} onChange={(e) => setAppSecret(e.target.value)} dir="ltr" required /></label>
                )}
              </div>
              {type !== "web_chat" && type !== "wechat" && (
                <label>
                  <span>{type === "telegram" ? "رمز البوت" : type === "viber" ? "رمز المصادقة" : type === "line" ? "رمز القناة" : "رمز الوصول"}</span>
                  <textarea value={accessToken} onChange={(e) => setAccessToken(e.target.value)} dir="ltr" rows={4} required />
                </label>
              )}
              <p>{channelTypeHint(type)}</p>
              <button className="cmp-btn cmp-btn-primary" type="submit" disabled={creating || !organizationId || !name.trim()}>
                {creating ? "جاري الحفظ…" : "حفظ"}
              </button>
            </form>
          )}
        </article>
        <section className="cmp-list-card ch-type-table">
          <div className="cmp-list-top">
            <div>
              <h2>قنوات {catalogTitle}</h2>
              <small>{typeRows.length.toLocaleString("ar")} قناة من هذا النوع فقط، ومنها المحفوظة الآن</small>
            </div>
          </div>
          <div className="cmp-table-scroll">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th className="cmp-sticky-name">القناة</th>
                  <th>الفرع</th>
                  <th>المعرّف</th>
                  <th>الحالة</th>
                  <th className="cmp-sticky-actions">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {typeRows.length === 0 && (
                  <tr>
                    <td colSpan={5}><p className="cmp-empty-inline">لا توجد قنوات {catalogTitle} بعد. تظهر هنا بعد الحفظ.</p></td>
                  </tr>
                )}
                {typeRows.map((item) => (
                  <tr key={item.channel_id} className={item.channel_id === createdId ? "is-active" : undefined}>
                    <td className="cmp-sticky-name" data-label="القناة"><strong>{item.channel_name}</strong></td>
                    <td data-label="الفرع">{orgMap.get(item.organization_id) ?? "—"}</td>
                    <td data-label="المعرّف" dir="ltr">{channelIdentity(item)}</td>
                    <td className="col-status" data-label="الحالة"><span className={`cmp-status-badge tone-${statusTone(item.channel_status)}`}>{formatChannelStatus(item.channel_status)}</span></td>
                    <td className="cmp-sticky-actions" data-label="إجراءات">
                      <div className="cmp-row-actions">
                        <Link to="/inbox" className="cmp-btn cmp-btn-sm">الوارد</Link>
                        {item.channel_status !== "active" && (
                          <button type="button" className="cmp-btn cmp-btn-sm cmp-btn-primary" onClick={() => openExisting(item)}>إكمال الربط</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        </>
      )}

      {step === "list" && <>
      <section className="cmp-kpis ch-kpis">
        <div className="cmp-kpi is-static">
          <span className="cmp-kpi-icon tone-teal"><CIcon name="layers" size={20} /></span>
          <span className="cmp-kpi-text"><span className="cmp-kpi-label">إجمالي القنوات</span><strong className="cmp-kpi-value">{stats.total}</strong></span>
        </div>
        <div className="cmp-kpi is-static">
          <span className="cmp-kpi-icon tone-green"><CIcon name="send" size={20} /></span>
          <span className="cmp-kpi-text"><span className="cmp-kpi-label">واتساب</span><strong className="cmp-kpi-value tone-green">{stats.whatsapp}</strong></span>
        </div>
        <div className="cmp-kpi is-static">
          <span className="cmp-kpi-icon tone-blue"><CIcon name="check" size={20} /></span>
          <span className="cmp-kpi-text"><span className="cmp-kpi-label">قنوات نشطة</span><strong className="cmp-kpi-value tone-blue">{stats.active}</strong></span>
        </div>
        <div className="cmp-kpi is-static">
          <span className="cmp-kpi-icon tone-cyan"><CIcon name="link" size={20} /></span>
          <span className="cmp-kpi-text"><span className="cmp-kpi-label">واتساب متصل</span><strong className="cmp-kpi-value">{stats.connected}</strong></span>
        </div>
        {board && (
          <>
            <div className="cmp-kpi is-static">
              <span className="cmp-kpi-icon tone-slate"><CIcon name="calendar" size={20} /></span>
              <span className="cmp-kpi-text"><span className="cmp-kpi-label">دورة MAC</span><strong className="cmp-kpi-value">{formatMacCycleMonth(board.cycle_month)}</strong></span>
            </div>
            <div className="cmp-kpi is-static">
              <span className="cmp-kpi-icon tone-purple"><CIcon name="users" size={20} /></span>
              <span className="cmp-kpi-text"><span className="cmp-kpi-label">MAC المجمّع</span><strong className="cmp-kpi-value">{formatMacBalance(board.mac_count, board.included_mac)}</strong></span>
            </div>
            <div className="cmp-kpi is-static">
              <span className="cmp-kpi-icon tone-green"><CIcon name="flag" size={20} /></span>
              <span className="cmp-kpi-text"><span className="cmp-kpi-label">الرصيد المتبقي</span><strong className="cmp-kpi-value">{board.is_over_mac ? "تجاوز" : board.mac_remaining.toLocaleString("ar")}</strong></span>
            </div>
            <div className="cmp-kpi is-static">
              <span className="cmp-kpi-icon tone-amber"><CIcon name="alert" size={20} /></span>
              <span className="cmp-kpi-text"><span className="cmp-kpi-label">{board.is_over_mac ? "رسوم التجاوز" : "حالة الرصيد"}</span><strong className="cmp-kpi-value">{board.is_over_mac ? `$${board.estimated_over_mac_charge.toFixed(0)}` : "ضمن الخطة"}</strong></span>
            </div>
          </>
        )}
      </section>

      <section className="cmp-card ch-note">
        <div>
          <strong>فوترة MAC مستقلة لكل قناة</strong>
          <small>
            {canManageBilling
              ? "عدّل فوترة MAC لكل قناة من صفحة الفوترة — الجدول هنا للعرض السريع فقط."
              : "كل قناة لها اشتراك وحصة MAC وOver MAC منفصلة. التفاصيل في صفحة الفوترة."}
          </small>
        </div>
        <span className="cmp-status-badge tone-green">مستقل</span>
      </section>

      <section className="cmp-card ch-note">
        <div>
          <strong>{setup.title}</strong>
          <small>{setup.detail}</small>
        </div>
        <span className={`cmp-status-badge tone-${setup.ready ? "green" : "amber"}`}>{setup.statusLabel}</span>
      </section>

      {boardPartial && (
        <p className="cmp-warn">تعذر تحميل تفاصيل MAC — القنوات معروضة من القائمة الأساسية. جرّب تحديث الصفحة.</p>
      )}

      {board?.is_over_mac && (
        <p className="cmp-warn">
          إجمالي تجاوز MAC عبر القنوات: {board.over_mac_count.toLocaleString("ar")} MAC
          {" "}({board.over_mac_blocks} × 100) · تقدير: ${board.estimated_over_mac_charge.toFixed(2)}
        </p>
      )}

      <section className="cmp-list-card">
        <div className="cmp-list-top">
          <div className="cmp-status-tabs" role="tablist">
            {[
              ["", "كل الحالات"],
              ["active", "نشطة"],
              ["pending", "قيد الإعداد"],
              ["disconnected", "غير متصلة"],
              ["suspended", "موقوفة"]
            ].map(([value, label]) => (
              <button key={value || "all"} type="button" className={`cmp-status-tab${statusFilter === value ? " is-active" : ""}`} onClick={() => setStatusFilter(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="cmp-toolbar-wrap">
          <div className="cmp-toolbar">
            <label className="cmp-search">
              <CIcon name="search" size={16} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث بالاسم أو الفرع أو الرقم" aria-label="بحث في القنوات" />
            </label>
            <label className="cmp-select">
              <select value={branchFilter} aria-label="الفرع" onChange={(e) => { const value = e.target.value; setBranchFilter(value); if (value) setOrganizationId(value); }}>
                <option value="">كل الأفرع</option>
                {(organizations.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="cmp-select">
              <select value={typeFilter} aria-label="النوع" onChange={(e) => setTypeFilter(e.target.value)}>
                <option value="">كل الأنواع</option>
                {CHANNEL_TYPE_OPTIONS.map((item) => <option key={item} value={item}>{formatChannelType(item)}</option>)}
              </select>
            </label>
            <label className="cmp-select">
              <select value={macFilter} aria-label="MAC" onChange={(e) => setMacFilter(e.target.value)}>
                <option value="">كل MAC</option>
                <option value="active">قنوات لها MAC</option>
                <option value="idle">بدون MAC</option>
                <option value="over">عند تجاوز الرصيد</option>
              </select>
            </label>
            {(channelsQuery.isError || usageBoard.isError) && (
              <button type="button" className="cmp-btn cmp-btn-sm" onClick={() => { void channelsQuery.refetch(); void usageBoard.refetch(); }}>إعادة المحاولة</button>
            )}
          </div>
        </div>
        <div className="cmp-table-scroll">
          <table className="cmp-table">
            <thead>
              <tr>
                <th className="cmp-sticky-name">القناة</th>
                <th>الفرع</th>
                <th>النوع</th>
                <th>MAC</th>
                <th>واتساب</th>
                <th>الحالة</th>
                <th className="cmp-sticky-actions">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={7}><p className="cmp-empty-inline">جاري التحميل…</p></td></tr>}
              {loadError && (
                <tr><td colSpan={7}><p className="cmp-inline-error cmp-table-error">تعذر تحميل القنوات. تحقق من الصلاحيات أو اتصال الخادم.</p></td></tr>
              )}
              {!isLoading && !loadError && filtered.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <p className="cmp-empty-inline">{visibleRows.length === 0 ? "لا توجد قنوات بعد. أضف قناة من الزر أعلاه." : "لا توجد نتائج مطابقة للبحث أو التصفية."}</p>
                  </td>
                </tr>
              )}
              {filtered.map((item) => (
                <tr key={item.channel_id}>
                  <td className="cmp-sticky-name" data-label="القناة">
                    <strong title={item.channel_name}>{item.channel_name}</strong>
                    {item.whatsapp_phone && <small dir="ltr"> {item.whatsapp_phone}</small>}
                  </td>
                  <td data-label="الفرع">{orgMap.get(item.organization_id) ?? "—"}</td>
                  <td data-label="النوع"><span className="cmp-mini-tag">{formatChannelType(item.channel_type)}</span></td>
                  <td data-label="MAC">{renderMacCell(item)}</td>
                  <td data-label="واتساب">{renderWhatsAppCell(item)}</td>
                  <td className="col-status" data-label="الحالة"><span className={`cmp-status-badge tone-${statusTone(item.channel_status)}`}>{formatChannelStatus(item.channel_status)}</span></td>
                  <td className="cmp-sticky-actions" data-label="إجراءات">
                    <div className="cmp-row-actions">
                      <Link to={`/channels/${item.channel_id}/mac`} className="cmp-btn cmp-btn-sm">MAC</Link>
                      {canManage && (() => {
                        const resume = resumeConnect(item);
                        if (resume && "href" in resume) return <Link to={resume.href} className="cmp-btn cmp-btn-sm cmp-btn-primary">إكمال الربط</Link>;
                        if (resume?.run === "messaging") return <button type="button" className="cmp-btn cmp-btn-sm cmp-btn-primary" onClick={() => openExisting(item)}>إكمال الربط</button>;
                        if (resume) return <button type="button" className="cmp-btn cmp-btn-sm cmp-btn-primary" onClick={() => activateWidget(item.channel_id)}>إكمال الربط</button>;
                        if (MESSAGING_TYPES.has(item.channel_type)) return <button type="button" className="cmp-btn cmp-btn-sm" onClick={() => openExisting(item)}>إعادة الفحص</button>;
                        if (item.channel_type === "whatsapp" && item.whatsapp_phone) return <Link to={`/whatsapp-connect?channel=${item.channel_id}`} className="cmp-btn cmp-btn-sm">الربط</Link>;
                        if (item.channel_type === "instagram") return <Link to={`/instagram-connect?channel=${item.channel_id}`} className="cmp-btn cmp-btn-sm">ربط</Link>;
                        if (item.channel_type === "messenger") return <Link to={`/messenger-connect?channel=${item.channel_id}`} className="cmp-btn cmp-btn-sm">ربط</Link>;
                        if (item.channel_type === "web_chat") return <button type="button" className="cmp-btn cmp-btn-sm" onClick={() => activateWidget(item.channel_id)}>الودجت</button>;
                        return null;
                      })()}
                      <Link to="/inbox" className="cmp-btn cmp-btn-sm">الوارد</Link>
                      {canManage && <button type="button" className="cmp-btn cmp-btn-sm" onClick={() => void archiveChannel(item)}>أرشفة</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      </>}
      </div>
    </main>
  );
}
