import type { MockClient, ScenarioInfo } from "../api/mock/mockClient";

/** Development-only controls, rendered in mock mode. Fully keyboard operable. */
export function ScenarioBar({
  scenarios,
  current,
  mock,
  onSelect,
  onStep,
}: {
  scenarios: ScenarioInfo[];
  current: string;
  mock: MockClient;
  onSelect: (name: string) => void;
  onStep: () => void;
}) {
  const { index, total } = mock.position();
  return (
    <section className="scenario-bar" aria-label="Mock scenario controls">
      <label>
        Scenario{" "}
        <select value={current} onChange={(e) => onSelect(e.target.value)}>
          {scenarios.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name}
              {s.snapshots > 0 ? ` (${s.snapshots} snapshots)` : ""}
            </option>
          ))}
        </select>
      </label>
      <button type="button" onClick={onStep} disabled={total === 0 || index >= total - 1}>
        Next snapshot{total > 0 ? ` (${index + 1}/${total})` : ""}
      </button>
    </section>
  );
}
