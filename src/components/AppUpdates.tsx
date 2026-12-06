import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/message";
import { isTauri } from "@/persistence/api";
import { useProject } from "@/state/project";

function closeUpdate(update: Update) {
  void update.close().catch(() => undefined);
}

export function AppUpdates() {
  return isTauri() ? <DesktopUpdates /> : null;
}

function DesktopUpdates() {
  const [version, setVersion] = useState("");
  const [update, setUpdate] = useState<Update | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const mounted = useRef(false);
  const saved = useProject((state) => state.saveState === "saved");
  const signed = import.meta.env.VITE_JOY_SIGNED_UPDATES;

  useEffect(() => {
    mounted.current = true;
    void getVersion()
      .then(setVersion)
      .catch(() => undefined);
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(
    () => () => {
      if (update) closeUpdate(update);
    },
    [update],
  );

  async function checkForUpdate() {
    setBusy(true);
    setStatus("Checking GitHub for updates…");
    try {
      const next = await check({ timeout: 15000 });
      if (!mounted.current) {
        if (next) closeUpdate(next);
        return;
      }
      setUpdate(next);
      setStatus(next ? `Joy ${next.version} is available.` : "Joy is up to date.");
    } catch (error) {
      setStatus(`Could not check for updates. ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function downloadUpdate(next: Update) {
    setBusy(true);
    setStatus(`Downloading Joy ${next.version}…`);
    try {
      await next.download(undefined, { timeout: 180000 });
      setDownloaded(true);
      setStatus(`Joy ${next.version} is ready to install.`);
    } catch (error) {
      setStatus(`Could not download the update. ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function installUpdate(next: Update) {
    if (useProject.getState().saveState !== "saved") return;
    setBusy(true);
    setStatus("Starting the Windows installer…");
    try {
      await next.install();
    } catch (error) {
      setDownloaded(false);
      setStatus(`Could not install the update. ${errorMessage(error)}`);
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>App updates</h2>
      {version ? <p className="quiet">Installed version {version}</p> : null}
      {signed ? (
        <>
          <p className="quiet">
            Joy contacts GitHub only when you check for or download an update.
          </p>
          {status ? <p role="status">{status}</p> : null}
          {!update ? (
            <button
              className="ghost"
              type="button"
              disabled={busy}
              onClick={() => void checkForUpdate()}
            >
              Check for updates
            </button>
          ) : downloaded ? (
            <button
              className="ghost"
              type="button"
              disabled={busy || !saved}
              onClick={() => void installUpdate(update)}
            >
              Install and restart
            </button>
          ) : (
            <button
              className="ghost"
              type="button"
              disabled={busy}
              onClick={() => void downloadUpdate(update)}
            >
              Download update
            </button>
          )}
          {downloaded && !saved ? (
            <p className="quiet">Wait for the manuscript to save before installing.</p>
          ) : null}
        </>
      ) : (
        <p className="quiet">
          To update this build, close Joy and run a newer installer for this edition.
        </p>
      )}
    </section>
  );
}
