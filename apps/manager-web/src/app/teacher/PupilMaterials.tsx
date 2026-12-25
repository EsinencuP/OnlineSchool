import { revokeTeacherMaterial, shareTeacherMaterial } from '@online-school/api-contracts';
import { Lock } from 'lucide-react';
import { useState } from 'react';
import { useCommand } from '../../api/command';
import { fmtDate } from '../../shared/format';
import { Empty } from '../../shared/ui';
import { Check } from '../form';
import { ProblemNote, Ready } from '../state';
import { useLibrary, useShared } from './data';
import { addMaterial, FileSign } from './parts';
import { Files } from '../upload';

/** What the pupil can open now, and one step to open one more file. */
export function PupilMaterials({
  enrollmentId,
  lesson,
}: {
  enrollmentId: string;
  /** The files opened after a lesson are signed with it in the cabinet of the pupil. */
  lesson?: { id: string; title: string };
}) {
  const shared = useShared(enrollmentId);
  const library = useLibrary();
  const { run, busy, error } = useCommand();
  const [download, setDownload] = useState(true);
  const open = shared.data?.items.filter((x) => !x.revokedAt) ?? [];
  const rest =
    library.data?.items.filter(
      (x) => x.status === 'VERIFIED' && !open.some((s) => s.fileId === x.fileId),
    ) ?? [];
  const share = (fileId: string) => {
    const body = {
      enrollmentId,
      canDownload: download,
      ...(lesson ? { lessonId: lesson.id, lessonTitle: lesson.title } : {}),
    };
    return run([fileId, body], (o) => shareTeacherMaterial(fileId, body, o), 'Файл открыт ученику');
  };
  return (
    <div className="stack">
      <div className="share-form">
        <div className="field">
          <span className="field-name">Открыть файл ученику</span>
          <select
            aria-label="Открыть файл из материалов"
            value=""
            disabled={busy || !rest.length}
            onChange={(e) => void share(e.target.value)}
          >
            <option value="">
              {rest.length ? 'Выбрать из материалов…' : 'Все файлы уже открыты'}
            </option>
            {rest.map((x) => (
              <option key={x.fileId} value={x.fileId}>
                {x.fileName}
              </option>
            ))}
          </select>
        </div>
        <Files
          label="Загрузить и открыть"
          files={[]}
          onChange={(files) => files[0] && void share(files[0].id)}
          add={addMaterial}
          max={1}
        />
        <Check
          label="Разрешить скачивать"
          checked={download}
          onChange={(e) => setDownload(e.target.checked)}
        />
      </div>
      <ProblemNote error={error} />
      <Ready of={shared} rows={2}>
        {() =>
          open.length ? (
            <ul className="rows">
              {open.map((x) => (
                <li key={x.permissionId} className="row">
                  <FileSign name={x.fileName} />
                  <span className="grow">
                    <b>{x.fileName}</b>
                    <span className="row-sub">
                      Открыт {fmtDate(x.sharedAt)}
                      {x.expiresAt ? `, до ${fmtDate(x.expiresAt)}` : ''}
                      {x.canDownload ? '' : ', без скачивания'}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        x.permissionId,
                        (o) => revokeTeacherMaterial(x.permissionId, o),
                        'Доступ закрыт',
                      )
                    }
                  >
                    <Lock size={16} /> Закрыть
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              mood="idea"
              title="Ученику пока ничего не открыто"
              text="Выберите файл, и он сразу появится в кабинете ученика."
            />
          )
        }
      </Ready>
    </div>
  );
}
