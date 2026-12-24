import { useState, type FormEvent } from "react";
import { DriveLock, SecretField } from "@/components/DriveLock";
import { syncedText, type DriveProject } from "@/data/drive";
import { useDrive } from "@/state/drive";

/** Keeping this project in the writer's own Google Drive. Part of Settings. */
export function DriveSync() {
  const { status, account, busy, error, connect, disconnect, turnOn, turnOff, sync } = useDrive();
  if (!status.available) return null;
  return (
    <section id="drive">
      <h2>Google Drive</h2>
      <p className="quiet">
        Keep this project in your own Google Drive, and write in it on your phone and your other
        computers. Joy sees only the files it puts there and the ones you choose for the Library,
        and your book goes to no one but Google.
      </p>
      {error ? (
        <p className="banner" role="alert">
          {error}
        </p>
      ) : null}
      {busy === "connecting" ? (
        <p role="status">Finish signing in to Google in your browser, then come back to Joy.</p>
      ) : null}
      {!status.connected ? (
        <div className="actions">
          <button
            className="primary"
            type="button"
            disabled={busy !== ""}
            onClick={() => void connect()}
          >
            Connect Google Drive
          </button>
        </div>
      ) : (
        <>
          <div className="toggle">
            <div>
              <strong>Sync this project</strong>
              <div className="quiet" role="status">
                {busy === "syncing"
                  ? "Syncing…"
                  : status.on
                    ? syncedText(status.synced, new Date())
                    : "Off. This project is only on this device."}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Sync this project"
              aria-checked={status.on}
              disabled={busy !== ""}
              onClick={() => void (status.on ? turnOff() : turnOn())}
            >
              {status.on ? "On" : "Off"}
            </button>
          </div>
          <div className="actions">
            {status.on ? (
              <button
                className="ghost"
                type="button"
                disabled={busy !== ""}
                onClick={() => void sync()}
              >
                Sync now
              </button>
            ) : null}
            <button
              className="texty"
              type="button"
              disabled={busy !== ""}
              onClick={() => void disconnect()}
            >
              Disconnect{account ? ` ${account}` : ""}
            </button>
          </div>
          <p className="quiet">
            If you write in the same scene on two devices before they sync, Joy keeps both. One is
            on the page and the other is in Versions.
          </p>
          <DriveLock />
        </>
      )}
    </section>
  );
}

/** Brings a project that is already in Drive to this device. Part of the welcome screens. */
export function OpenFromDrive({ folder }: { folder: () => Promise<string | null> }) {
  const { status, busy, error, connect, projects, open } = useDrive();
  const [found, setFound] = useState<DriveProject[] | null>(null);
  const [chosen, setChosen] = useState<DriveProject | null>(null);
  const [secret, setSecret] = useState("");
  if (!status.available) return null;

  async function look() {
    if (!useDrive.getState().status.connected && !(await connect())) return;
    const list = await projects();
    if (!useDrive.getState().error) setFound(list);
  }

  async function start(project: DriveProject, typed?: string) {
    const parent = await folder();
    if (parent) await open(project, parent, typed);
  }

  function unlock(event: FormEvent) {
    event.preventDefault();
    if (chosen) void start(chosen, secret);
  }

  return (
    <section className="from-drive">
      <button className="ghost" type="button" disabled={busy !== ""} onClick={() => void look()}>
        Open from Google Drive
      </button>
      {busy ? (
        <p role="status">
          {busy === "connecting"
            ? "Finish signing in to Google in your browser, then come back to Joy."
            : "Reading your Google Drive…"}
        </p>
      ) : null}
      {error ? (
        <p className="banner" role="alert">
          {error}
        </p>
      ) : null}
      {found && found.length === 0 ? (
        <p className="quiet">
          No Joy projects there yet. Open one on your other device, then turn on Google Drive in its
          Settings.
        </p>
      ) : null}
      {found?.map((project) => (
        <button
          className="phone-hit"
          type="button"
          key={project.folder}
          disabled={busy !== ""}
          aria-expanded={project.locked ? chosen === project : undefined}
          onClick={() => {
            setSecret("");
            if (project.locked) setChosen(project);
            else void start(project);
          }}
        >
          {project.name}
        </button>
      ))}
      {chosen ? (
        <form className="drive-lock" onSubmit={unlock}>
          <SecretField
            label={`Passphrase or recovery code for ${chosen.name}`}
            value={secret}
            onChange={setSecret}
          />
          <button className="primary" type="submit" disabled={busy !== "" || !secret.trim()}>
            Open
          </button>
        </form>
      ) : null}
    </section>
  );
}
