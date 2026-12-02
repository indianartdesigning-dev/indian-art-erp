"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

type DraftState<T> = {
  storageKey: string;
  value: T;
  isReady: boolean;
};

type StorageError = {
  storageKey: string;
  message: string;
};

type LocalStorageDraft<T> = {
  value: T;
  setValue: Dispatch<SetStateAction<T>>;
  isReady: boolean;
  storageError: string | null;
  clearDraft: () => void;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Draft storage is unavailable.";
}

export function useLocalStorageDraft<T>(storageKey: string, initialValue: T): LocalStorageDraft<T> {
  const [draft, setDraft] = useState<DraftState<T>>({
    storageKey,
    value: initialValue,
    isReady: false,
  });
  const draftRef = useRef(draft);
  const [storageError, setStorageError] = useState<StorageError | null>(null);
  const loadedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (loadedKeyRef.current === storageKey) return;

    let restoredValue = initialValue;
    let loadError: StorageError | null = null;

    try {
      const savedValue = window.localStorage.getItem(storageKey);
      if (savedValue !== null) restoredValue = JSON.parse(savedValue) as T;
    } catch (error) {
      loadError = { storageKey, message: errorMessage(error) };
    }

    loadedKeyRef.current = storageKey;
    const restoredDraft = { storageKey, value: restoredValue, isReady: true };
    draftRef.current = restoredDraft;
    setDraft(restoredDraft);
    setStorageError(loadError);
  }, [initialValue, storageKey]);

  const setValue = useCallback<Dispatch<SetStateAction<T>>>(
    (nextValue) => {
      const currentDraft = draftRef.current;
      if (!currentDraft.isReady || currentDraft.storageKey !== storageKey) return;

      const value = typeof nextValue === "function"
        ? (nextValue as (currentValue: T) => T)(currentDraft.value)
        : nextValue;
      const updatedDraft = { ...currentDraft, value };
      draftRef.current = updatedDraft;
      setDraft(updatedDraft);

      try {
        const serializedValue = JSON.stringify(value);
        if (serializedValue === undefined) {
          throw new Error("Draft data must be JSON-serializable.");
        }
        window.localStorage.setItem(storageKey, serializedValue);
        setStorageError(null);
      } catch (error) {
        setStorageError({ storageKey, message: errorMessage(error) });
      }
    },
    [storageKey]
  );

  const clearDraft = useCallback(() => {
    try {
      window.localStorage.removeItem(storageKey);
      setStorageError(null);
    } catch (error) {
      setStorageError({ storageKey, message: errorMessage(error) });
    }
  }, [storageKey]);

  return {
    value: draft.value,
    setValue,
    isReady: draft.isReady && draft.storageKey === storageKey,
    storageError: storageError?.storageKey === storageKey ? storageError.message : null,
    clearDraft,
  };
}
