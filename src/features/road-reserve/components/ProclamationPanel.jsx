import { useEffect, useMemo, useState } from "react";
import {
  changeProclamationStatus,
  createProclamation,
  listProclamations,
} from "../rrmsApi";

const KINDS = ["Corridor", "Reserve"];
const CLASSES = ["National", "District", "City", "Feeder"];
const RECORD_STATUSES = ["Proposed", "Gazetted", "Proclaimed", "Acquired"];
const STATUSES = [
  "Proposed",
  "Gazetted",
  "Proclaimed",
  "Upgraded",
  "Downgraded",
  "Deproclaimed",
  "Acquired",
];
const PARCEL_STATUSES = [
  "Identified",
  "Valued",
  "Owner notified",
  "Paid, not moved",
  "Moved out",
  "Demolished",
];
const EMPTY = {
  kind: "Reserve",
  official_name: "",
  official_number: "",
  classification: "National",
  width_m: "30",
  gazette_ref: "",
  proclaimed_date: "",
  legal_status: "Proposed",
  note: "",
};

function badge(status) {
  if (status === "Deproclaimed") return "rose";
  if (status === "Downgraded") return "amber";
  if (status === "Proposed") return "";
  return "teal";
}

function messageOf(error) {
  return error?.message || "The proclamation could not be saved.";
}

export default function ProclamationPanel({
  scenarioId,
  scenarioLabel,
  parcels,
  statusOf,
  canWrite,
}) {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [selectedId, setSelectedId] = useState("");
  const [nextStatus, setNextStatus] = useState("Proclaimed");
  const [nextClass, setNextClass] = useState("National");
  const [statusNote, setStatusNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const selected = rows.find((row) => row.id === selectedId) || rows[0] || null;

  useEffect(() => {
    if (!scenarioId) {
      setRows([]);
      setSelectedId("");
      return undefined;
    }
    let live = true;
    listProclamations(scenarioId)
      .then((list) => {
        if (!live) return;
        const next = Array.isArray(list) ? list : [];
        setRows(next);
        setSelectedId((current) =>
          next.some((row) => row.id === current) ? current : next[0]?.id || "",
        );
        setError("");
      })
      .catch((err) => {
        if (live) setError(messageOf(err));
      });
    return () => {
      live = false;
    };
  }, [scenarioId]);

  useEffect(() => {
    if (!selected) return;
    setNextClass(selected.classification || "National");
    setNextStatus(selected.legal_status === "Deproclaimed" ? "Proclaimed" : "Gazetted");
  }, [selected?.id]);

  const groups = useMemo(() => {
    const buckets = PARCEL_STATUSES.map((status) => ({ status, parcels: [] }));
    const byStatus = Object.fromEntries(buckets.map((bucket) => [bucket.status, bucket]));
    (parcels || []).forEach((parcel) => {
      const status = statusOf(parcel);
      const bucket = byStatus[status] || byStatus.Identified;
      bucket.parcels.push(parcel);
    });
    return buckets;
  }, [parcels, statusOf]);

  function setField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function onCreate(event) {
    event.preventDefault();
    if (!scenarioId || !canWrite) return;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const created = await createProclamation(scenarioId, {
        kind: form.kind,
        official_name: form.official_name.trim(),
        official_number: form.official_number.trim(),
        classification: form.classification,
        width_m: form.width_m ? Number(form.width_m) : null,
        gazette_ref: form.gazette_ref.trim() || null,
        proclaimed_date: form.proclaimed_date || null,
        legal_status: form.legal_status,
        note: form.note.trim(),
      });
      setRows((current) => [created, ...current.filter((row) => row.id !== created.id)]);
      setSelectedId(created.id);
      setForm(EMPTY);
      setSaved("Proclamation recorded.");
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function onStatus(event) {
    event.preventDefault();
    if (!selected || !canWrite) return;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const updated = await changeProclamationStatus(selected.id, {
        legal_status: nextStatus,
        classification: nextClass,
        note: statusNote.trim(),
      });
      setRows((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      setStatusNote("");
      setSaved("Status updated.");
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rr-proclaim">
      <div className="rr-title">
        <div>
          <p>Road Reserve / Proclamation tracking</p>
          <h2>{scenarioLabel || "Road proclamations"}</h2>
        </div>
      </div>

      {error && <p className="rr-hint">{error}</p>}
      {saved && <p className="rr-hint">{saved}</p>}

      <div className="rr-proclaim-layout">
        <form className="rr-card" onSubmit={onCreate}>
          <h3>Record a corridor or reserve</h3>
          <label className="stack">
            Kind
            <select value={form.kind} onChange={(event) => setField("kind", event.target.value)} disabled={!canWrite}>
              {KINDS.map((kind) => (
                <option key={kind}>{kind}</option>
              ))}
            </select>
          </label>
          <label className="stack">
            Official name
            <input
              value={form.official_name}
              onChange={(event) => setField("official_name", event.target.value)}
              maxLength={200}
              required
              disabled={!canWrite}
            />
          </label>
          <label className="stack">
            Official number
            <input
              value={form.official_number}
              onChange={(event) => setField("official_number", event.target.value)}
              maxLength={80}
              placeholder="NR 3"
              disabled={!canWrite}
            />
          </label>
          <label className="stack">
            Classification
            <select
              value={form.classification}
              onChange={(event) => setField("classification", event.target.value)}
              disabled={!canWrite}
            >
              {CLASSES.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="stack">
            Reserve width (m)
            <input
              type="number"
              min="1"
              max="200"
              value={form.width_m}
              onChange={(event) => setField("width_m", event.target.value)}
              disabled={!canWrite}
            />
          </label>
          <label className="stack">
            Gazette reference
            <input
              value={form.gazette_ref}
              onChange={(event) => setField("gazette_ref", event.target.value)}
              maxLength={120}
              disabled={!canWrite}
            />
          </label>
          <label className="stack">
            Proclaimed date
            <input
              type="date"
              value={form.proclaimed_date}
              onChange={(event) => setField("proclaimed_date", event.target.value)}
              disabled={!canWrite}
            />
          </label>
          <label className="stack">
            Opening status
            <select
              value={form.legal_status}
              onChange={(event) => setField("legal_status", event.target.value)}
              disabled={!canWrite}
            >
              {RECORD_STATUSES.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          <label className="stack">
            Note
            <textarea
              value={form.note}
              onChange={(event) => setField("note", event.target.value)}
              maxLength={2000}
              rows={3}
              disabled={!canWrite}
            />
          </label>
          <button type="submit" className="rr-btn solid" disabled={!scenarioId || !canWrite || busy}>
            Record proclamation
          </button>
        </form>

        <div className="rr-card">
          <h3>Proclamations on this scenario</h3>
          {!rows.length && <p className="rr-hint">No corridor or reserve has been recorded yet.</p>}
          <table className="rr-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Number</th>
                <th>Kind</th>
                <th>Class</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className={selected?.id === row.id ? "on" : ""}
                  onClick={() => setSelectedId(row.id)}
                >
                  <td>{row.official_name || "Untitled"}</td>
                  <td>{row.official_number || "—"}</td>
                  <td>{row.kind}</td>
                  <td>{row.classification}</td>
                  <td>
                    <span className={`rr-badge ${badge(row.legal_status)}`}>{row.legal_status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {selected && (
            <form className="rr-proclaim-status" onSubmit={onStatus}>
              <h3>
                {selected.official_name}
                {selected.gazette_ref ? ` · ${selected.gazette_ref}` : ""}
              </h3>
              <p className="rr-hint">
                {selected.kind}
                {selected.width_m ? `, ${selected.width_m} m` : ""}
                {selected.proclaimed_date ? `, proclaimed ${selected.proclaimed_date}` : ""}
              </p>
              <label className="stack">
                New status
                <select value={nextStatus} onChange={(event) => setNextStatus(event.target.value)} disabled={!canWrite}>
                  {STATUSES.map((status) => (
                    <option key={status}>{status}</option>
                  ))}
                </select>
              </label>
              <label className="stack">
                Classification after the change
                <select value={nextClass} onChange={(event) => setNextClass(event.target.value)} disabled={!canWrite}>
                  {CLASSES.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label className="stack">
                Reason
                <input
                  value={statusNote}
                  onChange={(event) => setStatusNote(event.target.value)}
                  maxLength={2000}
                  placeholder="Gazette notice, upgrade, or deproclamation reason"
                  disabled={!canWrite}
                />
              </label>
              <button type="submit" className="rr-btn solid" disabled={!canWrite || busy}>
                Update status
              </button>
              <h3>Status history</h3>
              {!selected.events?.length && <p className="rr-hint">No changes recorded yet.</p>}
              <ul className="rr-proclaim-history">
                {(selected.events || []).map((event) => (
                  <li key={event.id}>
                    <span className={`rr-badge ${badge(event.to_status)}`}>{event.to_status}</span>
                    <span>
                      {event.from_classification && event.to_classification && event.from_classification !== event.to_classification
                        ? `${event.from_classification} to ${event.to_classification}`
                        : event.to_classification || ""}
                      {event.note ? ` · ${event.note}` : ""}
                    </span>
                    <em>
                      {event.changed_by}
                      {event.changed_at ? ` · ${event.changed_at.slice(0, 16).replace("T", " ")}` : ""}
                    </em>
                  </li>
                ))}
              </ul>
            </form>
          )}
        </div>
      </div>

      <div className="rr-card">
        <h3>Parcels by acquisition status</h3>
        <div className="rr-board">
          {groups.map((group) => (
            <article key={group.status} className="rr-col">
              <header>
                <span>{group.status}</span>
                <b>{group.parcels.length}</b>
              </header>
              {group.parcels.slice(0, 8).map((parcel) => (
                <p key={parcel.key || parcel.upi}>
                  {parcel.upi || parcel.parcelNumber || parcel.key || "Parcel"}
                </p>
              ))}
              {group.parcels.length > 8 && <p className="rr-hint">+{group.parcels.length - 8} more</p>}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
