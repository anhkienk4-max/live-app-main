"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, Building2, Clock } from "lucide-react";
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

  const v40Tabs: Array<{ value: string; label: string; testId?: string; hidden?: boolean }> = [
    { value: "calendar", label: t("shiftCalendar") },
    { value: "open", label: t("openShifts") },
    { value: "mine", label: t("myShifts") },
    { value: "attendance", label: t("attendance"), testId: "calendar-tab-attendance" },
    { value: "notes", label: t("shiftNotes"), testId: "calendar-tab-notes", hidden: true },
    { value: "import", label: t("importSchedule") },
    { value: "history", label: t("importHistory") },
  ];

  return (
    <Tabs
      ref={workspace}
      value={tab}
      data-calendar-active-tab={tab}
      onValueChange={handleTabChange}
      className="min-w-0 w-full"
    >
      <div className="heading" data-testid="calendar-stable-header">
        <div>
          <h1>{t("calendar")}</h1>
          <p id="subtitle"><Clock aria-hidden="true" /> {t("calendarSubtitle")} · Asia/Ho_Chi_Minh (ICT)</p>
        </div>
        <div className="row" id="heading-actions" data-testid="calendar-tab-toolbar">
          {hasPermission(currentUser, "shifts.assign_staff") && (
            <Link href="/resources" className="btn small">
              <Building2 aria-hidden="true" />
              {t("studioCoordinator")}
            </Link>
          )}
          {tab === "calendar" && hasPermission(currentUser, "shifts.assign_staff") && (
            <button type="button" className="btn small primary" onClick={() => setCreateRequest(value => value + 1)}>
              <Plus aria-hidden="true" />
              {t("newShift")}
            </button>
          )}
        </div>
      </div>

      <div id="tabs" className="tabs" role="tablist" aria-label={t("calendar")} data-testid="calendar-stable-tabs">
        {v40Tabs.map(item =>
          item.value === "attendance" ? (
            <button
              key={item.value}
              type="button"
              role="tab"
              className="tab"
              aria-selected={tab === item.value}
              tabIndex={tab === item.value ? 0 : -1}
              data-testid="calendar-tab-attendance"
              onClick={() => handleTabChange(item.value)}
            >
              {item.label}
            </button>
          ) : item.value === "notes" ? (
            <button
              key={item.value}
              type="button"
              role="tab"
              className="hidden"
              aria-selected={tab === item.value}
              aria-hidden
              tabIndex={-1}
              data-testid="calendar-tab-notes"
              onClick={() => handleTabChange(item.value)}
            >
              {item.label}
            </button>
          ) : (
            <button
              key={item.value}
              type="button"
              role="tab"
              className={item.hidden ? "hidden" : "tab"}
              aria-selected={tab === item.value}
              aria-hidden={item.hidden || undefined}
              tabIndex={item.hidden ? -1 : tab === item.value ? 0 : -1}
              data-testid={item.testId}
              onClick={() => handleTabChange(item.value)}
            >
              {item.label}
            </button>
          )
        )}
        <TabsList className="hidden" aria-hidden="true">
          {v40Tabs.map(item => <TabsTrigger key={item.value} value={item.value}>{item.label}</TabsTrigger>)}
        </TabsList>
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
