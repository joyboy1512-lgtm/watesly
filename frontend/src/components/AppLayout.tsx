import { useMemo, useState } from "react";
import { NavLink, Outlet, Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { authStore } from "../stores/auth";
import { themeStore } from "../stores/theme";
import { useTheme } from "../hooks/useTheme";
import { useCurrentUser } from "../hooks/usePermissions";
import Icon from "./Icon";
import NotificationMenu from "./NotificationMenu";
import LanguageSwitcher from "./LanguageSwitcher";
import BrandLogo from "./BrandLogo";
import RequirePermission from "./RequirePermission";
import BranchSwitcher from "./BranchSwitcher";
import { filterNavItems, hasNavPermission } from "../lib/navPermissions";
import { formatRoleLabel, type MembershipRole } from "../lib/teamHelpers";

type NavTuple = readonly [string, string, string];

export default function AppLayout() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const location = useLocation();
  const isInboxRoute = location.pathname.startsWith("/inbox");
  const [mobileOpen, setMobileOpen] = useState(false);
  const profile = useCurrentUser();
  const displayName = profile.data?.full_name ?? "Watesly User";
  const branchSubtitle = profile.data?.branch_name?.trim() || t("shell.brandTagline");
  const roleSubtitle = profile.data?.is_super_admin
    ? t("shell.superAdmin")
    : profile.data?.role
      ? formatRoleLabel(profile.data.role as MembershipRole)
      : t("shell.member");
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "W";

  const navSections = useMemo(
    () =>
      [
        {
          id: "ops",
          label: t("nav.sectionOps"),
          items: [
            ["/dashboard", t("nav.dashboard"), "dashboard"],
            ["/inbox", t("nav.inbox"), "inbox"],
            ["/contacts", t("nav.contacts"), "team"],
            ["/crm", t("nav.crm"), "organization"]
          ] as const satisfies readonly NavTuple[]
        },
        {
          id: "content",
          label: t("nav.sectionContent"),
          items: [
            ["/catalog", t("nav.catalog"), "template"],
            ["/knowledge", t("nav.knowledge"), "template"],
            ["/ai", t("nav.ai"), "admin"],
            ["/quick-replies", t("nav.quickReplies"), "template"],
            ["/composer-library", t("nav.composerLibrary"), "template"],
            ["/templates", t("nav.templates"), "template"]
          ] as const satisfies readonly NavTuple[]
        },
        {
          id: "growth",
          label: t("nav.sectionGrowth"),
          items: [
            ["/campaigns", t("nav.campaigns"), "campaign"],
            ["/automations", t("nav.automations"), "campaign"],
            ["/analytics", t("nav.analytics"), "dashboard"],
            ["/reports", t("nav.reports"), "dashboard"]
          ] as const satisfies readonly NavTuple[]
        },
        {
          id: "channels",
          label: t("nav.sectionChannels"),
          items: [
            ["/channels", t("nav.channels"), "channel"],
            ["/whatsapp-connect", t("nav.whatsapp"), "whatsapp"],
            ["/instagram-connect", t("nav.instagram", { defaultValue: "ربط Instagram" }), "channel"],
            ["/whatsapp-account-tools", t("nav.accountTools"), "channel"]
          ] as const satisfies readonly NavTuple[]
        },
        {
          id: "manage",
          label: t("nav.sectionManage"),
          items: [
            ["/team", t("nav.team"), "team"],
            ["/assignments", t("nav.assignments"), "channel"],
            ["/organizations", t("nav.organizations"), "organization"],
            ["/billing", t("nav.billing"), "dashboard"],
            ["/developer", t("nav.developer"), "admin"],
            ["/trust-center", t("nav.trustCenter"), "admin"],
            ["/core-health", t("nav.coreHealth"), "dashboard"]
          ] as const satisfies readonly NavTuple[]
        }
      ] as const,
    [t]
  );

  const adminItems = profile.data?.is_super_admin
    ? ([
        ["/admin", t("nav.admin"), "admin"],
        ["/admin/site-content", t("nav.siteContent"), "template"]
      ] as const)
    : ([] as const);

  const permissions = profile.data?.permissions;
  const visibleSections = navSections
    .map((section) => ({
      ...section,
      items: filterNavItems(section.items, permissions)
    }))
    .filter((section) => section.items.length > 0);
  const visibleAdminItems = profile.data?.is_super_admin ? adminItems : ([] as typeof adminItems);
  const showCatalogShortcut = hasNavPermission(permissions, "contacts.view");

  const pageTitle = useMemo(() => {
    for (const section of navSections) {
      for (const [path, label] of section.items) {
        if (location.pathname === path || location.pathname.startsWith(`${path}/`)) {
          return label;
        }
      }
    }
    for (const [path, label] of adminItems) {
      if (location.pathname === path || location.pathname.startsWith(`${path}/`)) {
        return label;
      }
    }
    return t("shell.brandTagline");
  }, [adminItems, location.pathname, navSections, t]);

  return (
    <div className="app-shell">
      <button
        className="mobile-menu-button"
        onClick={() => setMobileOpen(true)}
        aria-label={t("shell.openMenu")}
      >
        <Icon name="menu" />
      </button>

      <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
        <div className="sidebar-top">
          <div className="brand-lockup sidebar-brand">
            <BrandLogo tone="light" size="md" />
            <small>{branchSubtitle}</small>
          </div>
          <button className="sidebar-close" onClick={() => setMobileOpen(false)}>
            <Icon name="close" />
          </button>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-nav-main">
            {visibleSections.map((section) => (
              <div key={section.id} className="sidebar-nav-section">
                <p className="sidebar-nav-label">{section.label}</p>
                {section.items.map(([to, label, icon]) => (
                  <NavLink
                    key={to}
                    to={to}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}
                  >
                    <Icon name={icon} />
                    <span>{label}</span>
                  </NavLink>
                ))}
              </div>
            ))}
          </div>
          {visibleAdminItems.length > 0 && (
            <div className="sidebar-nav-admin">
              <p className="sidebar-nav-label">{t("nav.sectionAdmin")}</p>
              {visibleAdminItems.map(([to, label, icon]) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}
                >
                  <Icon name={icon} />
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
          )}
        </nav>

        <div className="sidebar-footer">
          <button className="sidebar-action" onClick={() => themeStore.getState().toggleTheme()}>
            <Icon name={theme === "dark" ? "sun" : "moon"} />
            <span>{theme === "dark" ? t("shell.lightMode") : t("shell.darkMode")}</span>
          </button>
          <LanguageSwitcher />
          <button className="sidebar-action danger" onClick={() => authStore.getState().logout()}>
            <Icon name="close" />
            <span>{t("logout")}</span>
          </button>
        </div>
      </aside>

      {mobileOpen && <button className="sidebar-overlay" onClick={() => setMobileOpen(false)} />}

      <section className={`app-content${isInboxRoute ? " app-content--inbox" : ""}`}>
        <header className="topbar">
          <div className="topbar-context">
            <strong>{pageTitle}</strong>
            <small>{branchSubtitle}</small>
          </div>
          <div className="topbar-actions">
            <BranchSwitcher />
            {showCatalogShortcut && (
              <Link
                to="/catalog"
                className="topbar-catalog-btn"
                title={t("shell.catalogShortcut")}
                aria-label={t("shell.catalogShortcut")}
              >
                <Icon name="template" size={16} />
                <span>{t("shell.catalogShortcut")}</span>
              </Link>
            )}
            <NotificationMenu />
            <div className="user-chip">
              <div className="avatar">{initials}</div>
              <div className="user-copy">
                <strong>{displayName}</strong>
                <small>{roleSubtitle}</small>
              </div>
            </div>
          </div>
        </header>
        <RequirePermission>
          <Outlet />
        </RequirePermission>
      </section>
    </div>
  );
}
