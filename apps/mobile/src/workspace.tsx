import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { MobileFamily } from './session';

export interface Workspace {
  /** Null when Supabase is not configured: the app shows sample data only. */
  account: {
    userId: string;
    email: string;
    families: MobileFamily[] | null;
    reloadFamilies: () => void;
    signOut: () => void;
  } | null;
  activeFamily: MobileFamily | null;
  setActiveFamilyId: (familyId: string) => void;
}

const WorkspaceContext = createContext<Workspace | null>(null);

export function WorkspaceProvider({
  account,
  children,
}: {
  account: Workspace['account'];
  children: ReactNode;
}) {
  const [selectedId, setActiveFamilyId] = useState<string | null>(null);
  const families = account?.families;

  const value = useMemo<Workspace>(() => {
    // Falls back to the first family if the selected one is no longer accessible.
    const activeFamily = families?.find((f) => f.familyId === selectedId) ?? families?.[0] ?? null;
    return { account, activeFamily, setActiveFamilyId };
  }, [account, families, selectedId]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): Workspace {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return workspace;
}
