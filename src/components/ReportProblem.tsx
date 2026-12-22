import { getVersion } from "@tauri-apps/api/app";
import { useEffect, useState } from "react";
import { problemReport } from "@/data/problemReport";
import { isTauri } from "@/persistence/api";

/** Writes a report for the writer to send. Joy itself sends nothing. */
export function ReportProblem() {
  const [what, setWhat] = useState("");
  const [version, setVersion] = useState("(preview in a browser)");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    getVersion()
      .then((found) => {
        if (live) setVersion(found);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const report = problemReport(what, {
    version,
    edition: import.meta.env.VITE_JOY_EDITION === "pioneer" ? "pioneer" : "classic",
    system: navigator.userAgent,
    window: `${window.innerWidth} × ${window.innerHeight}`,
    online: navigator.onLine,
  });

  async function copy() {
    try {
      await navigator.clipboard.writeText(report);
      setNote("Copied. Paste it into an email or a message.");
    } catch {
      setNote("Joy could not copy it. Select the report below and copy it yourself.");
    }
  }

  return (
    <div className="report-problem">
      <p className="quiet">
        Joy sends nothing. It writes a short report for you to copy and send. The report holds what
        you type here and the facts shown below it, and nothing from your books.
      </p>
      <label className="field">
        <span>What happened, and what did you expect?</span>
        <textarea
          rows={4}
          value={what}
          onChange={(event) => {
            setWhat(event.target.value);
            setNote("");
          }}
        />
      </label>
      <pre aria-label="The whole report" tabIndex={0}>
        {report}
      </pre>
      <button className="ghost" type="button" onClick={() => void copy()}>
        Copy the report
      </button>
      {note ? (
        <p className="quiet" role="status">
          {note}
        </p>
      ) : null}
    </div>
  );
}
