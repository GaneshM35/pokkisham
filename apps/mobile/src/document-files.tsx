import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from './forms';
import {
  captureDocumentPhoto,
  pickDeviceDocument,
  pickPhotoLibrary,
  type PickedDocumentFile,
} from './document-native';
import { formatBytes } from './document-labels';
import { useTheme } from './theme';

export function FileSourcePicker({
  file,
  onPicked,
  disabled,
}: {
  file: PickedDocumentFile | null;
  onPicked: (file: PickedDocumentFile | null) => void;
  disabled?: boolean;
}) {
  const { c } = useTheme();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const picking = useRef(false);

  async function run(
    label: string,
    pick: () => Promise<Awaited<ReturnType<typeof pickDeviceDocument>>>,
  ) {
    if (picking.current || disabled) return;
    picking.current = true;
    setBusy(label);
    try {
      const result = await pick();
      if (!result.ok) {
        if (!result.cancelled) setError(result.message);
        return;
      }
      setError(null);
      onPicked(result.file);
    } finally {
      setBusy(null);
      picking.current = false;
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: c.text, fontSize: 13, fontWeight: '500' }}>File</Text>
      <Text style={{ color: c.textMuted, fontSize: 12 }}>
        PDF, JPEG, PNG or HEIC. Up to 20 MB. The stored type is checked from the file itself.
      </Text>
      {file && (
        <Text style={{ color: c.text, fontSize: 13 }}>
          {file.name} · {formatBytes(file.sizeBytes)}
        </Text>
      )}
      <Button
        variant="secondary"
        disabled={disabled}
        busy={busy === 'files'}
        busyLabel="Opening files…"
        onPress={() => void run('files', pickDeviceDocument)}
      >
        Choose from Files
      </Button>
      <Button
        variant="secondary"
        disabled={disabled}
        busy={busy === 'photos'}
        busyLabel="Opening photos…"
        onPress={() => void run('photos', pickPhotoLibrary)}
      >
        Choose from Photos
      </Button>
      <Button
        variant="secondary"
        disabled={disabled}
        busy={busy === 'camera'}
        busyLabel="Opening camera…"
        onPress={() => void run('camera', captureDocumentPhoto)}
      >
        Take a photo
      </Button>
      {file && (
        <Button variant="ghost" disabled={disabled} onPress={() => onPicked(null)}>
          Remove file
        </Button>
      )}
      {error && (
        <Text accessibilityLiveRegion="polite" style={{ color: c.negative, fontSize: 13 }}>
          {error}
        </Text>
      )}
    </View>
  );
}
