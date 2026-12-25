import {
  revokeTeacherMaterial,
  shareTeacherMaterial,
  type TeacherEnrollmentDto,
  type TeacherMaterialDto,
} from '@online-school/api-contracts';
import { useCommand } from '../../api/command';
import { fmtDate } from '../../shared/format';
import { Avatar, Badge, Empty, Panel } from '../../shared/ui';
import { PageHead, SearchField } from '../parts';
import { ProblemNote, Ready } from '../state';
import { fileSize } from '../student/Materials';
import { Files } from '../upload';
import { useUrl } from '../url';
import { useAccess, useEnrollments, useLibrary, type Access } from './data';
import { addMaterial, FileSign } from './parts';

/** Question of the page: which files I have and who can open them. */
export function TeacherMaterials() {
  const library = useLibrary();
  const enrollments = useEnrollments();
  const access = useAccess(enrollments.data?.items);
  const { get, set } = useUrl();
  const items = library.data?.items ?? [];
  const text = get('q').trim().toLowerCase();
  const shown = items.filter((x) => x.fileName.toLowerCase().includes(text));
  const opened = items.find((x) => x.fileId === get('open'));
  return (
    <>
      <PageHead title="Материалы">
        {items.length > 8 && <SearchField text="Название файла" />}
        <div className="upload-top">
          <Files
            label="Загрузить файл"
            files={[]}
            onChange={(files) => files[0] && set({ open: files[0].id })}
            add={addMaterial}
            max={1}
          />
        </div>
      </PageHead>
      <Ready of={library} rows={5}>
        {({ more }) => (
          <section className="card">
            {shown.length ? (
              <ul className="rows library">
                {shown.map((x) => (
                  <li key={x.fileId}>
                    <button type="button" className="row" onClick={() => set({ open: x.fileId })}>
                      <FileSign name={x.fileName} />
                      <span className="grow">
                        <b>{x.fileName}</b>
                        <span className="row-sub">
                          {fileSize(x.sizeBytes)}, загружен {fmtDate(x.createdAt)}
                        </span>
                      </span>
                      {x.status === 'PENDING' ? (
                        <Badge tone="yellow">Проверяется</Badge>
                      ) : (
                        <Who of={access.data?.filter((a) => a.fileId === x.fileId)} />
                      )}
                    </button>
                  </li>
                ))}
                {more && <li className="muted small desk-more">Показаны последние 200 файлов.</li>}
              </ul>
            ) : (
              <Empty
                mood={items.length ? 'search' : 'idea'}
                title={items.length ? 'Такого файла нет' : 'Файлов пока нет'}
                {...(items.length
                  ? {}
                  : { text: 'Загрузите конспект или задачник, а потом откройте его ученикам.' })}
              />
            )}
          </section>
        )}
      </Ready>
      {opened && opened.status === 'VERIFIED' && (
        <Panel title="Кому открыт файл" variant="modal" onClose={() => set({ open: null })}>
          <div className="line">
            <FileSign name={opened.fileName} />
            <b className="file-name">{opened.fileName}</b>
          </div>
          <Ready of={enrollments}>
            {({ items: pupils }) => (
              <ul className="rows access">
                {pupils.map((x) => (
                  <Pupil
                    key={x.enrollmentId}
                    of={x}
                    file={opened}
                    access={access.data?.find(
                      (a) =>
                        a.fileId === opened.fileId && a.enrollment.enrollmentId === x.enrollmentId,
                    )}
                    known={!!access.data}
                  />
                ))}
              </ul>
            )}
          </Ready>
        </Panel>
      )}
    </>
  );
}

const MOST = 4;
function Who({ of }: { of: Access[] | undefined }) {
  if (!of) return null;
  if (!of.length) return <span className="muted small">Никому не открыт</span>;
  const names = of.map((x) => x.enrollment.studentName);
  return (
    <span
      className="who"
      role="img"
      aria-label={`Открыт: ${names.join(', ')}`}
      title={names.join(', ')}
    >
      {names.slice(0, MOST).map((name) => (
        <Avatar key={name} name={name} />
      ))}
      {names.length > MOST && <span className="avatar">+{names.length - MOST}</span>}
    </span>
  );
}

function Pupil({
  of,
  file,
  access,
  known,
}: {
  of: TeacherEnrollmentDto;
  file: TeacherMaterialDto;
  access: Access | undefined;
  known: boolean;
}) {
  const { run, busy, error } = useCommand();
  const change = () => {
    if (access)
      return run(
        access.permissionId,
        (o) => revokeTeacherMaterial(access.permissionId, o),
        'Доступ закрыт',
      );
    const body = { enrollmentId: of.enrollmentId, canDownload: true };
    return run(body, (o) => shareTeacherMaterial(file.fileId, body, o), 'Файл открыт ученику');
  };
  return (
    <li>
      <label className="row">
        <Avatar name={of.studentName} />
        <span className="grow">
          <b>{of.studentName}</b>
          <span className="row-sub">
            {access ? `Открыт ${fmtDate(access.sharedAt)}` : 'Закрыт'}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={!!access}
          disabled={busy || !known}
          onChange={() => void change()}
        />
      </label>
      <ProblemNote error={error} />
    </li>
  );
}
