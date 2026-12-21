// privacy-center: the Inertia page of GET /privacy (workflows/v1/privacy-center/center/center.json).
// Copy it to client/src/pages/Privacy/Center.tsx after `blokctl add spa`; its props are typed by
// .blok/pages.d.ts from the workflow's result, so a field the workflow does not return fails tsc.
import { router, useForm, usePage } from "@inertiajs/react";

type Props = BlokPages["Privacy/Center"];
type Request = Props["requests"][number];

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "");

const STATUS: Record<Request["status"], string> = {
  ready: "Ready",
  scheduled: "Scheduled",
  erasing: "In progress",
  done: "Done",
  cancelled: "Cancelled",
};

export default function Center({ purposes, requests, eraseGraceDays, exportValidDays, errors }: Props) {
  const page = usePage() as unknown as { flash?: { success?: string } };
  const erase = useForm({ confirm: "" });
  const pending = requests.find((r) => r.kind === "erase" && (r.status === "scheduled" || r.status === "erasing"));

  const choose = (purpose: string, granted: boolean) =>
    router.post("/privacy/center/consents", { purpose, granted }, { preserveScroll: true });

  return (
    <main style={{ maxWidth: 720, margin: "2rem auto", fontFamily: "system-ui, sans-serif" }}>
      <h1>Privacy</h1>
      {page.flash?.success && <p role="status">{page.flash.success}</p>}
      {errors.purpose && <p role="alert">{errors.purpose}</p>}
      {errors.conflict && <p role="alert">{errors.conflict}</p>}

      <section>
        <h2>Consents</h2>
        <ul style={{ listStyle: "none", padding: 0 }}>
          {purposes.map((p) => (
            <li key={p.purpose} style={{ marginBottom: "1rem" }}>
              <label>
                <input
                  type="checkbox"
                  checked={p.state === "granted"}
                  onChange={(e) => choose(p.purpose, e.currentTarget.checked)}
                />{" "}
                <strong>{p.title}</strong>
              </label>
              <div>{p.description}</div>
              <small>
                {p.state === "unset" ? "Not decided yet" : `${p.state === "granted" ? "Granted" : "Revoked"} ${when(p.decidedAt)}`}
                {p.outdated === 1 && ` (under terms ${p.decidedTerms}; the terms are now ${p.termsVersion})`}
              </small>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Your data</h2>
        <p>A JSON file with everything this app keeps about you. Its link works for {exportValidDays} days.</p>
        <button type="button" onClick={() => router.post("/privacy/center/export")}>
          Export my data
        </button>
      </section>

      <section>
        <h2>Delete my account</h2>
        {pending ? (
          <>
            <p>
              Your account {pending.status === "erasing" ? "is being deleted" : `will be deleted on ${when(pending.dueAt)}`}.
            </p>
            {pending.status === "scheduled" && (
              <button type="button" onClick={() => router.post("/privacy/center/erase/cancel")}>
                Cancel the deletion
              </button>
            )}
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              erase.post("/privacy/center/erase");
            }}
          >
            <p>
              Your account and its data are deleted {eraseGraceDays} days after you ask; you can cancel until then.
              Type DELETE to confirm.
            </p>
            <input value={erase.data.confirm} onChange={(e) => erase.setData("confirm", e.currentTarget.value)} />
            <button type="submit" disabled={erase.processing}>
              Delete my account
            </button>
            {errors.confirm && <p role="alert">{errors.confirm}</p>}
          </form>
        )}
      </section>

      <section>
        <h2>Requests</h2>
        {requests.length === 0 ? (
          <p>No requests yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Asked</th>
                <th>What</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.createdAt)}</td>
                  <td>{r.kind === "export" ? "Data export" : "Account deletion"}</td>
                  <td>{STATUS[r.status]}</td>
                  <td>
                    {r.kind === "export" && r.expiresAt && new Date(r.expiresAt) > new Date() ? (
                      <a href={`/privacy/center/exports/${r.id}`}>Download (until {when(r.expiresAt)})</a>
                    ) : r.kind === "erase" && r.dueAt && r.status === "scheduled" ? (
                      `on ${when(r.dueAt)}`
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
