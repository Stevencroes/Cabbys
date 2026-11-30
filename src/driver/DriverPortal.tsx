// The portal's routing, behind the approval gate. Home is the shift
// dashboard; the week planner is /drive/week. The ride detail runs
// "bare" — no top bar, no tabs — because it is a single job in progress
// and the only action that matters is the one pinned to its foot.
import { useEffect } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import DriverGuard from "./DriverGuard";
import DriverShell from "./DriverShell";
import Dashboard from "./screens/Dashboard";
import Schedule from "./screens/Schedule";
import Pool from "./screens/Pool";
import RideDetail from "./screens/RideDetail";
import Earnings from "./screens/Earnings";
import History from "./screens/History";
import Profile from "./screens/Profile";
import { alertPermission, registerAlertWorker } from "./lib/notify";

/**
 * Put the installable-app tags in the head, and return how to take them
 * out again. The site's own theme-colour is the midnight ground; on the
 * white portal it painted a navy strip above the page in Safari and an
 * installed app's status bar, so it is swapped for white while a driver
 * screen is up and handed back on the way out.
 */
function installAppTags(): () => void {
  const added: HTMLElement[] = [];
  const add = (tag: "link" | "meta", attrs: Record<string, string>) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.setAttribute("data-drive-app", "");
    document.head.appendChild(el);
    added.push(el);
  };
  add("link", { rel: "manifest", href: "/drive.webmanifest" });
  add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
  add("meta", { name: "mobile-web-app-capable", content: "yes" });
  add("meta", { name: "apple-mobile-web-app-title", content: "Cabby's Driver" });
  add("meta", { name: "apple-mobile-web-app-status-bar-style", content: "default" });
  const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const was = theme?.getAttribute("content") ?? null;
  theme?.setAttribute("content", "#FFFFFF");
  return () => {
    for (const el of added) el.remove();
    if (theme && was !== null) theme.setAttribute("content", was);
  };
}

export default function DriverPortal() {
  const { pathname } = useLocation();
  const bare = /^\/drive\/ride\//.test(pathname);

  // Suppresses the site-wide grain for as long as a driver screen is up.
  // Set on <body> rather than scoped in CSS because the overlay belongs to
  // body::after, which no selector inside the portal can reach.
  useEffect(() => {
    document.body.classList.add("drive-route");
    return () => document.body.classList.remove("drive-route");
  }, []);

  // The portal as an app on the home screen. Added here, on /drive routes
  // only, rather than in index.html: a manifest in the shared head would
  // offer "Install Cabby's Driver" to every guest booking a transfer, and
  // the theme colour there is the passenger site's midnight. iOS reads
  // these at the moment "Add to Home Screen" is tapped, so tags put in
  // place on mount are the ones it uses. The notification worker is
  // registered only once a driver has said yes to notifications — before
  // that it has nothing to do (src/driver/lib/notify.ts).
  useEffect(() => {
    const undo = installAppTags();
    if (alertPermission() === "granted") void registerAlertWorker();
    return undo;
  }, []);

  return (
    <DriverGuard>
      {(driver, reload) => (
        <DriverShell driver={driver} bare={bare}>
          <Routes>
            {/* Home is the shift — what's next and what today holds; the
                week planner is one tap away, under the same tab. */}
            <Route index element={<Dashboard driver={driver} />} />
            <Route path="week" element={<Schedule driver={driver} />} />
            <Route path="pool" element={<Pool />} />
            <Route path="ride/:id" element={<RideDetail />} />
            <Route path="earnings" element={<Earnings driver={driver} />} />
            <Route path="history" element={<History driver={driver} />} />
            <Route path="profile" element={<Profile driver={driver} onSaved={reload} />} />
            <Route path="*" element={<Navigate to="/drive" replace />} />
          </Routes>
        </DriverShell>
      )}
    </DriverGuard>
  );
}
