// Kontrollen av planlösningen tar en stund (rutnät över varje rum), så den räknas om först när man
// har slutat ändra en kort stund i stället för vid varje musrörelse.
import { useEffect, useState } from 'react';
import { planCheck, type PlanIssue } from '../model/plancheck';
import { useStore } from '../store';

export function usePlanIssues(active = true): PlanIssue[] | null {
  const house = useStore((s) => s.house);
  const dragging = useStore((s) => !!s.transientBase);
  const [res, setRes] = useState<PlanIssue[] | null>(null);
  useEffect(() => {
    if (!active || dragging) return;
    const t = setTimeout(() => setRes(planCheck(house)), res ? 400 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [house, active, dragging]);
  return active ? res : null;
}
