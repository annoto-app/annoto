import { useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { AnnotoObject } from '../../types/domain';
import {
  computeDefaultMapping,
  compatibleSources,
  droppedSources,
  type ConversionMapping,
} from '../../lib/types/typeConversion';
import { Button } from '../ui/Button';
import { Dialog, useDialog } from '../ui/Dialog';
import { Select } from '../ui/Select';

interface Props {
  object: AnnotoObject;
  onClose: () => void;
}

export function ConvertTypeDialog({ object, onClose }: Props) {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const convertObject = useWorkspaceSelector((s) => s.convertObject);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);

  const fromType = objectTypes.find((t) => t.id === object.typeId) ?? null;
  const fromProps = fromType?.properties ?? [];
  // Exclude the current type and Daily Note — converting into Daily Note would
  // produce a daily with a non-ISO title, breaking the date-keyed navigation.
  const targets = objectTypes.filter((t) => t.id !== object.typeId && t.id !== dailyNoteTypeId);

  const [toTypeId, setToTypeId] = useState('');
  const [mapping, setMapping] = useState<ConversionMapping>({});
  const toType = objectTypes.find((t) => t.id === toTypeId) ?? null;

  const dialog = useDialog(onClose);

  function pickTarget(id: string) {
    setToTypeId(id);
    const target = objectTypes.find((t) => t.id === id);
    setMapping(target ? computeDefaultMapping(fromProps, target.properties, object.properties) : {});
  }

  const dropped = toType ? droppedSources(mapping, fromProps, object.properties) : [];

  return (
    <Dialog
      control={dialog}
      title="Convert type"
      footer={
        <>
          <Button variant="ghost" onClick={dialog.close}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!toType}
            onClick={() => {
              void convertObject(object.id, toTypeId, mapping);
              dialog.close();
            }}
          >
            Convert
          </Button>
        </>
      }
    >
      <label className="convert-target">
        <span className="convert-target__label">Target type</span>
        <Select aria-label="Target type" value={toTypeId} onChange={(e) => pickTarget(e.target.value)}>
          <option value="">Select a type…</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </Select>
      </label>

      {toType && (
        toType.properties.length === 0 ? (
          <p className="convert-hint">{toType.name} has no properties.</p>
        ) : (
          <>
            <p className="convert-hint">Each property of {toType.name} takes its value from:</p>
            <div className="convert-mapping">
              {toType.properties.map((np) => (
                <div key={np.id} className="convert-row">
                  <span className="convert-row__name">
                    {np.name || 'Untitled'}
                    <span className="convert-row__kind">{np.kind}</span>
                  </span>
                  <Select
                    size="sm"
                    aria-label={`Source for ${np.name || 'Untitled'}`}
                    value={mapping[np.id] ?? ''}
                    onChange={(e) => {
                      const sourceId = e.target.value || null;
                      setMapping((m) => ({ ...m, [np.id]: sourceId }));
                    }}
                  >
                    <option value="">Leave empty</option>
                    {compatibleSources(np, fromProps).map((op) => (
                      <option key={op.id} value={op.id}>{op.name || 'Untitled'}</option>
                    ))}
                  </Select>
                </div>
              ))}
            </div>
          </>
        )
      )}

      {dropped.length > 0 && (
        <div className="convert-dropped" role="note">
          <span className="convert-dropped__title">Values that will be dropped</span>
          <span>{dropped.map((p) => p.name || 'Untitled').join(', ')}</span>
        </div>
      )}
    </Dialog>
  );
}
