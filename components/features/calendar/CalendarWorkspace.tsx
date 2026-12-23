"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, Building2 } from "lucide-react";
import { V40PageHeader } from "@/components/ui/v40/V40Primitives";
import { CalendarView } from "@/components/features/calendar/CalendarView";
import {
  ImportHistoryPanel,
  ScheduleImportPanel,
} from "@/components/features/calendar/ScheduleImportPanel";
import { ShiftRegistrationBoard } from "@/components/features/calendar/ShiftRegistrationBoard";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTranslation } from "@/lib/i18n";
import { useCurrentUser } from "@/lib/hooks/useCurrentUser";
import { hasPermission } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { resolveSystemPermission } from "@/lib/permissions";
import { useRouter, useSearchParams, usePathname } from "next/navigation";

const VALID_CALENDAR_TABS = [
  "calendar",
  "open",
  "mine",
  "attendance",
  "notes",
  "import",
  "history",
];

export function CalendarWorkspace() {
  const { currentUser } = useCurrentUser();
  const identity = currentUser ? currentUser.id + ':' + resolveSystemPermission(currentUser) + ':' + currentUser.updated_at : '';
  // Retain TTL-bound identity-scoped reference data when navigating away and back.
  return <CalendarIdentityWorkspace key={identity} />;
}

function CalendarIdentityWorkspace() {
  const { t, language } = useTranslation();
  const en = language === 'en';
  const { currentUser } = useCurrentUser();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialTab = searchParams.get("tab");
  const defaultTab = currentUser?.role === 'staff' ? 'mine' : 'calendar';
  const [tab, setTab] = React.useState(
    initialTab &&
      VALID_CALENDAR_TABS.includes(initialTab)
      ? initialTab
      : defaultTab,
  );
  const [createRequest, setCreateRequest] = React.useState(0);
  const [visitedTabs, setVisitedTabs] = React.useState(() => new Set([tab]));
  const tabScroll = React.useRef<Record<string, number>>({});
  const workspace = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const currentTab = params.get("tab");
      const nextTab = currentTab && VALID_CALENDAR_TABS.includes(currentTab) ? currentTab : defaultTab;
      setTab(nextTab);
      setVisitedTabs(current => current.has(nextTab) ? current : new Set(current).add(nextTab));
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [defaultTab]);

  React.useEffect(() => {
    const root = workspace.current;
    const main = root?.closest('main');
    if (!root || !main) return;
    const top = tabScroll.current[tab] ?? 0;
    const observer = new ResizeObserver(() => {
      main.scrollTo({ top });
      if (main.scrollHeight - main.clientHeight >= top) observer.disconnect();
    });
    observer.observe(root);
    const stop = () => observer.disconnect();
    main.addEventListener('wheel', stop, { passive: true });
    main.addEventListener('touchstart', stop, { passive: true });
    main.addEventListener('keydown', stop);
    return () => {
      observer.disconnect();
      main.removeEventListener('wheel', stop);
      main.removeEventListener('touchstart', stop);
      main.removeEventListener('keydown', stop);
    };
  }, [tab]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const action = searchParams.get("action");
      const currentTab = searchParams.get("tab");
      if (!action && !currentTab) return;
      let nextTab = tab;
      if (
        action === "create" &&
        hasPermission(currentUser, "shifts.assign_staff")
      ) {
        nextTab = "calendar";
        setCreateRequest((v) => v + 1);
      } else if (
        action === "import" &&
        hasPermission(currentUser, "shifts.import")
      ) {
        nextTab = "import";
      }

      if (
        currentTab &&
        VALID_CALENDAR_TABS.includes(currentTab)
      ) {
        nextTab = currentTab;
      }

      if (nextTab !== tab) {
        tabScroll.current[tab] = workspace.current?.closest('main')?.scrollTop ?? 0;
        setTab(nextTab);
      }
      setVisitedTabs((current) => current.has(nextTab) ? current : new Set(current).add(nextTab));

      if (action) {
        const next = new URLSearchParams(searchParams.toString());
        next.delete("action");
        const qs = next.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [searchParams, pathname, router, currentUser, tab]);

  const handleTabChange = (value: string) => {
    tabScroll.current[tab] = workspace.current?.closest('main')?.scrollTop ?? 0;
    setTab(value);
    setVisitedTabs((current) => current.has(value) ? current : new Set(current).add(value));
    const next = new URLSearchParams(window.location.search);
    next.set("tab", value);
    const qs = next.toString();
    window.history.pushState(null, "", qs ? `${pathname}?${qs}` : pathname);
    window.dispatchEvent(new Event("ada-calendar-tab-change"));
  };

  return (
    <Tabs
      ref={workspace}
      value={tab}
      data-calendar-active-tab={tab}
      onValueChange={handleTabChange}
      className="min-w-0 w-full space-y-3"
    >
      <V40PageHeader
        data-testid="calendar-stable-header"
        title={t("calendar")}
        subtitle={<span>{t("calendarSubtitle")} · Asia/Ho_Chi_Minh (ICT)</span>}
        actions={
          hasPermission(currentUser, "shifts.assign_staff") ? (
            <Link
              href="/resources"
              className="inline-flex h-9 items-center gap-1.5 rounded-[7px] border border-[#d6e0ec] bg-white px-3 text-[12.5px] font-semibold text-[#0f172a] hover:border-[#93c5fd]"
            >
              <Building2 className="h-3.5 w-3.5 text-[#2563eb]" />
              {t("studioCoordinator")}
            </Link>
          ) : undefined
        }
      />
      <div className="min-w-0 max-w-full overflow-x-auto overflow-y-hidden" data-testid="calendar-stable-tabs">
        <TabsList aria-label={t("calendar")} className="!flex !h-auto !w-max !min-w-max !flex-nowrap justify-start sm:!min-w-0">
          <TabsTrigger className="!flex-none px-3 py-2" value="calendar">{t("shiftCalendar")}</TabsTrigger>
          <TabsTrigger className="!flex-none px-3 py-2" value="open">{t("openShifts")}</TabsTrigger>
          <TabsTrigger className="!flex-none px-3 py-2" value="mine">{t("myShifts")}</TabsTrigger>
          <TabsTrigger className="!flex-none px-3 py-2" value="attendance" data-testid="calendar-tab-attendance">{t("attendance")}</TabsTrigger>
          {/* G6: Shift Notes belong to a shift (Shift Detail > Notes). Trigger hidden; value kept so legacy ?tab=notes links stay valid. */}
          <TabsTrigger className="hidden" value="notes" data-testid="calendar-tab-notes" aria-hidden="true" tabIndex={-1}>{t("shiftNotes")}</TabsTrigger>
          <TabsTrigger className="!flex-none px-3 py-2" value="import">{t("importSchedule")}</TabsTrigger>
          <TabsTrigger className="!flex-none px-3 py-2" value="history">{t("importHistory")}</TabsTrigger>
        </TabsList>
      </div>
      <div className="flex min-h-10 flex-wrap items-center gap-2" data-testid="calendar-tab-toolbar">
        {tab === "calendar" && hasPermission(currentUser, "shifts.assign_staff") && <Button size="sm" onClick={() => setCreateRequest(value => value + 1)}><Plus className="mr-2 h-4 w-4" />{t("newShift")}</Button>}
      </div>
      <TabsContent className="min-w-0 w-full" value="calendar">
        <CalendarView createRequest={createRequest} />
      </TabsContent>
      <TabsContent className="min-w-0 w-full" value="open">
        {visitedTabs.has("open") && <ShiftRegistrationBoard mode="open" />}
      </TabsContent>
      <TabsContent className="min-w-0 w-full" value="mine">
        {visitedTabs.has("mine") && <ShiftRegistrationBoard mode="mine" />}
      </TabsContent>
      <TabsContent className="min-w-0 w-full" value="attendance">
        {visitedTabs.has("attendance") && (
          <>
            <p className="mb-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600" data-testid="attendance-scope-hint">
              {en
                ? 'Pick one of your shifts to check in / check out and track evidence. Registration, PASS/Swap and shift management stay in My Shifts.'
                : 'Chọn ca của bạn để Check-in / Check-out và theo dõi minh chứng. Đăng ký, PASS/Đổi ca và quản lý ca nằm ở mục Ca của tôi.'}{' '}
              <button type="button" className="font-medium text-indigo-700 underline" data-testid="attendance-scope-hint-link" onClick={() => handleTabChange("mine")}>
                {en ? 'Open My Shifts' : 'Mở Ca của tôi'}
              </button>
            </p>
            <ShiftRegistrationBoard mode="mine" defaultDetailTab="attendance" />
          </>
        )}
      </TabsContent>
      <TabsContent className="min-w-0 w-full" value="notes">
        {visitedTabs.has("notes") && (
          <>
            <p className="mb-3 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900" data-testid="notes-moved-hint">
              {en
                ? 'Operational notes now live inside each shift. Open a shift below and use its Notes tab; history, category and author are preserved.'
                : 'Ghi chú vận hành nay nằm trong từng ca. Mở một ca bên dưới và dùng tab Ghi chú; lịch sử, phân loại và người ghi được giữ nguyên.'}
            </p>
            <ShiftRegistrationBoard mode={currentUser?.role === 'staff' ? 'mine' : 'open'} defaultDetailTab="notes" />
          </>
        )}
      </TabsContent>
      <TabsContent className="min-w-0 w-full" value="import">
        <ScheduleImportPanel />
      </TabsContent>
      <TabsContent className="min-w-0 w-full" value="history">
        <ImportHistoryPanel />
      </TabsContent>
    </Tabs>
  );
}
