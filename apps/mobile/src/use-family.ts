import { useCallback, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { loadFamilyDetails, useLoader } from './family-data';
import { useWorkspace } from './workspace';

/**
 * Details of the active family, reloaded whenever the screen comes into view
 * so changes made on another tab (or the web) show up.
 */
export function useActiveFamilyDetails() {
  const workspace = useWorkspace();
  const familyId = workspace.activeFamily?.familyId ?? null;
  const loader = useLoader(familyId, loadFamilyDetails);
  const { refresh } = loader;

  // The first focus coincides with the initial load, so only later visits reload.
  const visited = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (visited.current) refresh(true);
      visited.current = true;
    }, [refresh]),
  );

  /** After a change: reload this family and the list of families. */
  const reloadAll = useCallback(() => {
    workspace.account?.reloadFamilies();
    refresh(true);
  }, [workspace.account, refresh]);

  return { ...workspace, ...loader, reloadAll };
}
