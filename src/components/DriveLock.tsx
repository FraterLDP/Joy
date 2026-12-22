import { useId, useState, type FormEvent } from "react";
import { passphraseTrouble } from "@/data/drive";
import { useDrive } from "@/state/drive";

/** A passphrase, hidden unless the writer asks to see it. */
export function SecretField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  fresh?: boolean;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <div className="secret">
        <input
          id={id}
          type={shown ? "text" : "password"}
          value={props.value}
          autoComplete={props.fresh ? "new-password" : "current-password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(event) => props.onChange(event.target.value)}
        />
        <button
          className="texty"
          type="button"
          aria-pressed={shown}
          aria-label={`Show ${props.label.toLowerCase()}`}
          onClick={() => setShown(!shown)}
        >
          {shown ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  );
}

function NewPassphrase(props: {
  action: string;
  busy: boolean;
  onDone: (passphrase: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [trouble, setTrouble] = useState("");

  const retype = (set: (value: string) => void) => (value: string) => {
    set(value);
    setTrouble("");
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const wrong = passphraseTrouble(first, second);
    setTrouble(wrong);
    if (!wrong && (await props.onDone(first))) props.onCancel();
  }

  return (
    <form className="drive-lock" onSubmit={(event) => void submit(event)}>
      <p>
        <strong>Joy cannot reset this passphrase.</strong> You type it once on each device. If you
        lose it, the recovery code you get next is the only other way in.
      </p>
      <SecretField label="New passphrase" value={first} onChange={retype(setFirst)} fresh />
      <SecretField
        label="The same passphrase again"
        value={second}
        onChange={retype(setSecond)}
        fresh
      />
      {trouble ? (
        <p className="banner" role="alert">
          {trouble}
        </p>
      ) : null}
      <div className="actions">
        <button className="primary" type="submit" disabled={props.busy}>
          {props.action}
        </button>
        <button className="ghost" type="button" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function RecoveryCode({ code, onKept }: { code: string; onKept: () => void }) {
  const [copied, setCopied] = useState("");
  return (
    <div className="drive-lock" role="group" aria-label="Recovery code">
      <p>
        <strong>Write down this recovery code.</strong> It opens the book if you lose the
        passphrase, and Joy shows it only now. Keep it somewhere other than Google Drive.
      </p>
      <p className="recovery-code">{code}</p>
      <div className="actions">
        <button className="primary" type="button" onClick={onKept}>
          I have written it down
        </button>
        <button
          className="ghost"
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(code).then(
              () => setCopied("Copied."),
              () => setCopied("Joy could not copy it. Select the code and copy it by hand."),
            )
          }
        >
          Copy
        </button>
        <span role="status">{copied}</span>
      </div>
    </div>
  );
}

function Unlock() {
  const { busy, unlock } = useDrive();
  const [secret, setSecret] = useState("");
  return (
    <form
      className="drive-lock"
      onSubmit={(event) => {
        event.preventDefault();
        void unlock(secret);
      }}
    >
      <p>
        This project is encrypted in Google Drive. Type its passphrase once, and Joy can sync it on
        this device.
      </p>
      <SecretField label="Passphrase or recovery code" value={secret} onChange={setSecret} />
      <div className="actions">
        <button className="primary" type="submit" disabled={busy !== "" || !secret.trim()}>
          Unlock and sync
        </button>
      </div>
    </form>
  );
}

/** Whether Google can read this project. Part of the Google Drive settings. */
export function DriveLock() {
  const { status, busy, asking, code, encrypt, decrypt, changePassphrase, codeKept } = useDrive();
  const [doing, setDoing] = useState<"" | "encrypt" | "change" | "stop">("");
  const close = () => setDoing("");
  if (asking || status.locked) return <Unlock />;
  if (code) return <RecoveryCode code={code} onKept={codeKept} />;

  if (!status.encrypted) {
    return (
      <div className="encryption">
        <h3>Encryption</h3>
        {status.moving ? (
          <p className="quiet">
            The encrypted copy is still in Google Drive. It goes to Drive&apos;s trash when this
            sync finishes.
          </p>
        ) : null}
        <p className="quiet">
          Google can read the files in your Drive. If you encrypt this project, only your passphrase
          opens it, and Google sees only the number and size of the files and when they change. The
          files on this device stay as they are.
        </p>
        {doing === "encrypt" ? (
          <NewPassphrase
            action={status.on ? "Encrypt this project" : "Encrypt and sync"}
            busy={busy !== ""}
            onDone={encrypt}
            onCancel={close}
          />
        ) : (
          <div className="actions">
            <button
              className="ghost"
              type="button"
              disabled={busy !== ""}
              onClick={() => setDoing("encrypt")}
            >
              {status.on ? "Encrypt this project…" : "Sync it encrypted…"}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="encryption">
      <h3>Encryption</h3>
      <p>Encrypted. Only your passphrase or recovery code opens this project in Google Drive.</p>
      <p className="quiet">
        {status.moving
          ? "The readable copy is still in Google Drive. It goes to Drive's trash when this sync finishes."
          : "If this project was in Google Drive before you encrypted it, the readable copy is in Drive's trash for 30 days. Empty the trash to remove it sooner."}
      </p>
      {doing === "change" ? (
        <>
          <p className="quiet">
            Someone who knows the old passphrase and kept old copies of the files can still open
            them. To shut them out of new writing, stop encrypting and then encrypt again.
          </p>
          <NewPassphrase
            action="Change passphrase"
            busy={busy !== ""}
            onDone={changePassphrase}
            onCancel={close}
          />
        </>
      ) : doing === "stop" ? (
        <div className="drive-lock" role="group" aria-label="Stop encrypting">
          <p>
            Google will be able to read this project again. Your other devices will stop syncing it
            until you turn sync off and on again there.
          </p>
          <div className="actions">
            <button
              className="primary"
              type="button"
              disabled={busy !== ""}
              onClick={() => void decrypt().then((done) => done && close())}
            >
              Stop encrypting
            </button>
            <button className="ghost" type="button" onClick={close}>
              Keep it encrypted
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button
            className="ghost"
            type="button"
            disabled={busy !== ""}
            onClick={() => setDoing("change")}
          >
            Change passphrase…
          </button>
          <button
            className="texty"
            type="button"
            disabled={busy !== ""}
            onClick={() => setDoing("stop")}
          >
            Stop encrypting…
          </button>
        </div>
      )}
    </div>
  );
}
