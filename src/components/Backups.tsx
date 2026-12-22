import { useCallback, useEffect, useState } from "react";
import { normalizeAutoBackup, type AutoBackupSettings, type BackupFile } from "@/data/autoBackup";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

const SHOWN = 5;

/** Where the backups go, when they are made, and how to get one back. */
export function Backups() {
  const path = useProject((state) => state.opened?.path ?? "");
  const busy = useProject((state) => state.busy);
  const backup = useProject((state) => state.backup);
  const restoreBackup = useProject((state) => state.restoreBackup);
  const [settings, setSettings] = useState<AutoBackupSettings | null>(null);
  const [files, setFiles] = useState<BackupFile[]>([]);
  const [all, setAll] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    if (!path) return null;
    const api = await projectApi();
    return Promise.all([
      api.readAutoBackup(path).then(normalizeAutoBackup),
      api.listBackups(path).catch(() => []),
    ]);
  }, [path]);

  useEffect(() => {
    let live = true;
    load()
      .then((found) => {
        if (!live || !found) return;
        setSettings(found[0]);
        setFiles(found[1]);
      })
      .catch((error: unknown) => {
        if (live) setNote(errorMessage(error));
      });
    return () => {
      live = false;
    };
  }, [load]);

  if (!settings) return null;

  async function save(next: AutoBackupSettings) {
    try {
      const api = await projectApi();
      setSettings(await api.writeAutoBackup(path, normalizeAutoBackup(next)));
      setFiles(await api.listBackups(path));
      setNote("");
    } catch (error) {
      setNote(errorMessage(error));
    }
  }

  const latest = files[0];
  return (
    <section id="backups">
      <h2>Backups</h2>
      <p className="quiet">
        {settings.when === "off"
          ? "Automatic backups are off. If this computer fails, Joy has no copy to bring back."
          : latest
            ? `Last backup: ${when(latest.saved)}.`
            : "The first backup is made when you close the project."}
      </p>
      <label className="field">
        <span>Automatic backup</span>
        <select
          aria-label="Automatic backup"
          value={settings.when}
          onChange={(event) =>
            void save({ ...settings, when: event.target.value as AutoBackupSettings["when"] })
          }
        >
          <option value="both">When the project opens and closes</option>
          <option value="open">When the project opens</option>
          <option value="close">When the project closes</option>
          <option value="off">Off</option>
        </select>
      </label>
      <label className="field">
        <span>Backups to keep</span>
        <input
          type="number"
          min={1}
          max={50}
          aria-label="Backups to keep"
          value={settings.keep}
          onChange={(event) => setSettings({ ...settings, keep: Number(event.target.value) })}
          onBlur={() => void save(settings)}
        />
      </label>
      <p className="quiet">Joy also keeps the last backup of each of the 14 most recent days.</p>
      <p className="quiet">
        Kept in {settings.folder || "a folder beside the project"}. A folder on another drive is
        safer still.
      </p>
      <div className="actions">
        <button
          className="ghost"
          type="button"
          onClick={() => {
            void (async () => {
              const folder = await (await projectApi()).pickDirectory();
              if (folder) await save({ ...settings, folder });
            })();
          }}
        >
          Choose backup folder
        </button>
        {settings.folder ? (
          <button
            className="texty"
            type="button"
            onClick={() => void save({ ...settings, folder: "" })}
          >
            Use the folder beside the project
          </button>
        ) : null}
        <button className="ghost" type="button" onClick={() => void backup()}>
          Back up the project
        </button>
      </div>
      {note ? (
        <p className="banner" role="alert">
          {note}
        </p>
      ) : null}
      <h3>Restore</h3>
      <p className="quiet">
        A backup opens as a second project. The one you have now is not changed.
      </p>
      {files.length > 0 ? (
        <ul className="backups" aria-label="Backups">
          {(all ? files : files.slice(0, SHOWN)).map((file) => (
            <li key={file.path}>
              <span>{when(file.saved)}</span>
              <button
                className="ghost"
                type="button"
                disabled={busy}
                aria-label={`Restore the backup from ${when(file.saved)}`}
                onClick={() => void restoreBackup(file.path)}
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="actions">
        {files.length > SHOWN ? (
          <button className="texty" type="button" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${files.length}`}
          </button>
        ) : null}
        <button
          className="texty"
          type="button"
          disabled={busy}
          onClick={() => void restoreBackup()}
        >
          Restore from a file
        </button>
      </div>
    </section>
  );
}

function when(saved: string): string {
  const date = new Date(saved);
  if (Number.isNaN(date.getTime())) return saved;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
