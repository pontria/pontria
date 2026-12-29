"use client";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@ha-manager/ui/breadcrumb";
import { Button } from "@ha-manager/ui/button";
import {
  Activity,
  Archive,
  Cable,
  CircleUserRound,
  Database,
  FileInput,
  Globe,
  House,
  KeyRound,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
  MenuIcon,
  Network,
  Rocket,
  Server,
  Settings,
  Users,
  XIcon,
} from "@ha-manager/ui/icons";
import {
  Popover,
  PopoverDescription,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "@ha-manager/ui/popover";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@ha-manager/ui/sidebar";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { type ReactNode, useState } from "react";
import { useTranslations } from "../../lib/i18n/client";
import type { Translate } from "../../lib/i18n/translate";
import { send } from "../login/actions";
import { PontriaLogo } from "../pontria-logo";

type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
};

type NavGroup = {
  label?: string;
  items: NavItem[];
};

function overview(t: Translate): NavItem {
  return {
    label: t("Overview"),
    href: "/app",
    icon: LayoutDashboard,
  };
}

function profile(t: Translate): NavItem {
  return {
    label: t("My profile"),
    href: "/app/profile",
    icon: CircleUserRound,
  };
}

function navigationGroups(admin: boolean, t: Translate): NavGroup[] {
  const groups: NavGroup[] = [
    {
      label: t("Infrastructure"),
      items: [
        { label: t("Servers"), href: "/app/servers", icon: Server },
        { label: t("Networks"), href: "/app/networks", icon: Network },
      ],
    },
    {
      label: t("Data"),
      items: [
        { label: t("PostgreSQL HA"), href: "/app/clusters", icon: Database },
        { label: t("Redis HA"), href: "/app/redis", icon: KeyRound },
      ],
    },
    {
      label: t("Connectivity"),
      items: [
        { label: t("Access points"), href: "/app/access", icon: Cable },
        { label: t("Exposures"), href: "/app/exposures", icon: Globe },
      ],
    },
    {
      label: t("Operations"),
      items: [
        { label: t("Deployments"), href: "/app/deployments", icon: Rocket },
        { label: t("Backups"), href: "/app/backups", icon: Archive },
        { label: t("Monitoring"), href: "/app/monitoring", icon: Activity },
        {
          label: t("Import"),
          href: "/app/imports",
          icon: FileInput,
        },
      ],
    },
  ];
  const administration: NavItem[] = [
    { label: t("Settings"), href: "/app/settings", icon: Settings },
  ];
  if (admin) {
    administration.push({
      label: t("Users"),
      href: "/app/users",
      icon: Users,
    });
  }
  groups.push({ label: t("Administration"), items: administration });
  return groups;
}

function isActivePath(pathname: string, href: string): boolean {
  return (
    pathname === href || (href !== "/app" && pathname.startsWith(`${href}/`))
  );
}

function pageLabel(
  pathname: string,
  admin: boolean,
  t: Translate,
): string | undefined {
  const items = [
    overview(t),
    profile(t),
    ...navigationGroups(admin, t).flatMap((group) => group.items),
  ];
  return items.find((item) => isActivePath(pathname, item.href))?.label;
}

function AppSidebar({
  admin,
  name,
  roleLabel,
  workspaceName,
}: {
  admin: boolean;
  name: string;
  roleLabel: string;
  workspaceName: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { isMobile, setOpenMobile } = useSidebar();
  const t = useTranslations();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [accountOpen, setAccountOpen] = useState(false);
  const groups = navigationGroups(admin, t);
  const overviewItem = overview(t);
  const profileItem = profile(t);

  function closeMobile() {
    if (isMobile) setOpenMobile(false);
  }

  async function logout() {
    setPending(true);
    setError("");
    try {
      const result = await send("/auth/sign-out", "POST");
      if (!result.ok) throw new Error();
      router.replace("/login");
      router.refresh();
    } catch {
      setError(t("Sign out failed. Please try again."));
    } finally {
      setPending(false);
    }
  }

  const currentTheme = theme ?? "system";
  const themeOptions = [
    { value: "system", label: t("System") },
    { value: "light", label: t("Light") },
    { value: "dark", label: t("Dark") },
  ] as const;

  return (
    <Sidebar
      collapsible="icon"
      className="border-sidebar-border"
      navigationDescription={t("Workspace main navigation.")}
      navigationLabel={t("Navigation")}
    >
      <SidebarHeader className="gap-0 p-3 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:p-2">
        <div className="flex w-full items-center gap-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-2">
          <Link
            aria-label="Pontria"
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent focus-visible:ring-2 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:p-0"
            href="/app"
            onClick={closeMobile}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-brand/25 bg-brand/10 text-brand shadow-xs/5">
              <PontriaLogo className="size-4" />
            </span>
            <span className="grid min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
              <span className="truncate font-semibold text-sm">Pontria</span>
              <span className="truncate text-muted-foreground text-xs">
                {workspaceName}
              </span>
            </span>
          </Link>
          {isMobile ? (
            <Button
              aria-label={t("Close navigation")}
              className="shrink-0 text-muted-foreground"
              onClick={() => setOpenMobile(false)}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <XIcon aria-hidden="true" />
            </Button>
          ) : (
            <SidebarTrigger
              className="shrink-0 text-muted-foreground"
              label={t("Toggle navigation")}
            />
          )}
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="pt-1">
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={isActivePath(pathname, overviewItem.href)}
                  render={
                    <Link
                      aria-current={
                        isActivePath(pathname, overviewItem.href)
                          ? "page"
                          : undefined
                      }
                      href={overviewItem.href}
                      onClick={closeMobile}
                    />
                  }
                  tooltip={overviewItem.label}
                >
                  <overviewItem.icon
                    aria-hidden="true"
                    className={
                      isActivePath(pathname, overviewItem.href)
                        ? "text-brand"
                        : undefined
                    }
                  />
                  <span>{overviewItem.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {groups.map((group) => (
          <SidebarGroup className="pt-0" key={group.label}>
            <SidebarGroupLabel className="h-7 px-2 font-medium text-muted-foreground text-xs">
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const active = isActivePath(pathname, item.href);
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        isActive={active}
                        render={
                          <Link
                            aria-current={active ? "page" : undefined}
                            href={item.href}
                            onClick={closeMobile}
                          />
                        }
                        tooltip={item.label}
                      >
                        <item.icon
                          aria-hidden="true"
                          className={active ? "text-brand" : undefined}
                        />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="border-sidebar-border border-t p-3 group-data-[collapsible=icon]:p-2">
        <Popover onOpenChange={setAccountOpen} open={accountOpen}>
          <PopoverTrigger
            render={
              <button
                aria-label={t("{name} account ({role})", {
                  name,
                  role: roleLabel,
                })}
                className="group/account flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sidebar-foreground outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:bg-sidebar-accent focus-visible:text-sidebar-accent-foreground focus-visible:ring-2 data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
                type="button"
              />
            }
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full border bg-background text-muted-foreground">
              <CircleUserRound aria-hidden="true" className="size-4" />
            </span>
            <span className="grid min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
              <span className="truncate font-medium text-sm">{name}</span>
              <span className="truncate text-xs">{roleLabel}</span>
            </span>
          </PopoverTrigger>
          <PopoverPopup
            align="start"
            className="w-64 max-w-[calc(100vw-2rem)]"
            side="top"
            sideOffset={8}
          >
            <div className="grid gap-3">
              <div className="grid gap-0.5 border-b pb-3">
                <PopoverTitle className="truncate font-semibold text-sm leading-5">
                  {name}
                </PopoverTitle>
                <PopoverDescription className="truncate text-foreground/80 text-xs">
                  {roleLabel}
                </PopoverDescription>
              </div>
              <div className="grid gap-1">
                <Button
                  className="w-full justify-start"
                  onClick={() => {
                    setAccountOpen(false);
                    closeMobile();
                  }}
                  render={<Link href={profileItem.href} />}
                  variant="ghost"
                >
                  <profileItem.icon aria-hidden="true" />
                  {profileItem.label}
                </Button>
                <div className="grid gap-1.5 rounded-lg border p-2">
                  <p className="px-1 font-medium text-muted-foreground text-xs">
                    {t("Theme")}
                  </p>
                  <div className="grid grid-cols-3 gap-1">
                    {themeOptions.map((option) => (
                      <Button
                        aria-pressed={currentTheme === option.value}
                        className={`w-full justify-center ${
                          currentTheme === option.value
                            ? "font-medium text-foreground"
                            : "text-muted-foreground"
                        }`}
                        key={option.value}
                        onClick={() => setTheme(option.value)}
                        size="xs"
                        variant={
                          currentTheme === option.value ? "secondary" : "ghost"
                        }
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                </div>
                <Button
                  className="w-full justify-start"
                  disabled={pending}
                  loading={pending}
                  onClick={logout}
                  variant="ghost"
                >
                  <LogOut aria-hidden="true" />
                  {t("Sign out")}
                </Button>
              </div>
              {error && (
                <p className="text-destructive text-xs" role="alert">
                  {error}
                </p>
              )}
            </div>
          </PopoverPopup>
        </Popover>
      </SidebarFooter>
    </Sidebar>
  );
}

function AppTopbar({
  admin,
  workspaceName,
}: {
  admin: boolean;
  workspaceName: string;
}) {
  const pathname = usePathname();
  const { isMobile, toggleSidebar } = useSidebar();
  const t = useTranslations();
  const current = pageLabel(pathname, admin, t) ?? t("Overview");

  return (
    <div className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4 md:px-6">
      {isMobile && (
        <Button
          className="-ms-1 shrink-0"
          onClick={toggleSidebar}
          size="icon"
          type="button"
          variant="ghost"
        >
          <MenuIcon aria-hidden="true" />
          <span className="sr-only">Menu</span>
        </Button>
      )}
      <Breadcrumb aria-label={t("Breadcrumb")} className="min-w-0 flex-1">
        <BreadcrumbList className="flex-nowrap gap-1.5 sm:gap-2">
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbLink
              className="flex min-w-0 items-center gap-1.5"
              render={<Link href="/app" />}
            >
              <House aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{workspaceName}</span>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbPage className="truncate">{current}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
    </div>
  );
}

export function AppShell({
  admin,
  defaultOpen,
  name,
  roleLabel,
  workspaceName,
  children,
}: {
  admin: boolean;
  defaultOpen: boolean;
  name: string;
  roleLabel: string;
  workspaceName: string;
  children: ReactNode;
}) {
  const t = useTranslations();
  return (
    <>
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:font-medium focus:text-primary-foreground focus:text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        href="#main-content"
      >
        {t("Skip to content")}
      </a>
      <SidebarProvider defaultOpen={defaultOpen}>
        <AppSidebar
          admin={admin}
          name={name}
          roleLabel={roleLabel}
          workspaceName={workspaceName}
        />
        <SidebarInset className="outline-none" id="main-content" tabIndex={-1}>
          <AppTopbar admin={admin} workspaceName={workspaceName} />
          <div className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col p-4 md:p-6 lg:p-8">
            <div className="grid gap-6">{children}</div>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </>
  );
}
