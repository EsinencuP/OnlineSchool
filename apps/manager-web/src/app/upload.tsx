import {
  confirmContractDocumentUpload,
  requestContractDocumentUpload,
  type RequestContractDocumentDto,
} from '@online-school/api-contracts';
import { useState } from 'react';
import { useCommand } from '../api/command';
import { Input } from './form';
import { ProblemNote } from './state';

const TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

/** Uploads a private file at once; the form gets the id of the checked file in a hidden field. */
export function FileInput({
  label,
  kind,
  name = 'documentId',
  required,
}: {
  label: string;
  kind: NonNullable<RequestContractDocumentDto['kind']>;
  name?: string;
  required?: boolean;
}) {
  const command = useCommand();
  const [state, setState] = useState<{ id?: string; text?: string }>({});
  const pick = async (file: File | undefined) => {
    setState({});
    if (!file) return;
    if (!TYPES.includes(file.type)) return setState({ text: 'Подходят PDF, JPG и PNG.' });
    setState({ text: 'Загружаем и проверяем на вирусы…' });
    const body = {
      kind,
      fileName: file.name,
      fileSizeBytes: file.size,
      mimeType: file.type as RequestContractDocumentDto['mimeType'],
    };
    const target = await command.run(body, (o) => requestContractDocumentUpload(body, o));
    if (!target) return setState({});
    try {
      const sent = await fetch(target.uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type },
      });
      if (!sent.ok) throw new Error();
    } catch {
      return setState({ text: 'Файл не загрузился. Проверьте связь и выберите его ещё раз.' });
    }
    const checked = await command.run(target.id, (o) =>
      confirmContractDocumentUpload(target.id, o),
    );
    setState(checked ? { id: checked.id, text: 'Файл проверен.' } : {});
  };
  return (
    <>
      <Input
        label={label}
        type="file"
        accept={TYPES.join(',')}
        required={required && !state.id}
        hint={state.text}
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {state.id && <input type="hidden" name={name} value={state.id} />}
      <ProblemNote error={command.error} />
    </>
  );
}
