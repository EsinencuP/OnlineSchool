import {
  getStudentMaterials,
  getStudentMaterialUrl,
  type MaterialItemDto,
} from '@online-school/api-contracts';
import { Download, FileText, Headphones, Image, Search, Video } from 'lucide-react';
import { useState } from 'react';
import { useData } from '../../api/data';
import { byNumber } from '../../api/pages';
import { fmtDate } from '../../shared/format';
import { subjectArt } from '../../shared/subjects';
import { Empty } from '../../shared/ui';
import { openFile, PageHead } from '../parts';
import { Ready } from '../state';

const KIND = [
  { of: 'image/', Icon: Image, name: 'Картинка' },
  { of: 'audio/', Icon: Headphones, name: 'Аудио' },
  { of: 'video/', Icon: Video, name: 'Видео' },
  { of: '', Icon: FileText, name: 'Документ' },
];
export const fileKind = (mime: string) => KIND.find((x) => mime.startsWith(x.of))!;
export const fileSize = (bytes: number) =>
  bytes >= 1_000_000
    ? `${(bytes / 1_000_000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} МБ`
    : `${Math.max(1, Math.round(bytes / 1000))} КБ`;

export function StudentMaterials() {
  const materials = useData('student/materials', (o) =>
    byNumber((page) => getStudentMaterials({ page, pageSize: 100 }, o)),
  );
  const [subject, setSubject] = useState<string>();
  const [query, setQuery] = useState('');
  const all = materials.data?.items ?? [];
  const names = [...new Set(all.map((x) => x.subjectName))];
  const text = query.trim().toLowerCase();
  const shown = all.filter(
    (x) =>
      (!subject || x.subjectName === subject) &&
      (!text || `${x.fileName} ${x.lessonTitle ?? ''}`.toLowerCase().includes(text)),
  );
  return (
    <>
      <PageHead title="Материалы" />
      {all.length > 0 && (
        <div className="toolbar">
          <div className="filter-search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label="Найти материал"
              placeholder="Название или тема"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {names.length > 1 && (
            <div className="chips" role="group" aria-label="Предмет">
              {names.map((x) => (
                <button
                  key={x}
                  type="button"
                  className="chip"
                  aria-pressed={subject === x}
                  onClick={() => setSubject(subject === x ? undefined : x)}
                >
                  <span className={`chip-sign tone-${subjectArt(x).tone}`}>
                    <img src={subjectArt(x).symbol} alt="" />
                  </span>
                  {x}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <Ready of={materials} rows={5}>
        {() =>
          shown.length ? (
            <ul className="grid-3">
              {shown.map((x) => (
                <li key={`${x.fileId}${x.sharedAt}`}>
                  <Material of={x} />
                </li>
              ))}
            </ul>
          ) : (
            <section className="card">
              {all.length ? (
                <Empty
                  mood="search"
                  title="Ничего не нашлось"
                  text="Попробуй другое слово или предмет."
                />
              ) : (
                <Empty
                  mood="idea"
                  title="Материалов пока нет"
                  text="Преподаватель добавит сюда файлы к урокам."
                />
              )}
            </section>
          )
        }
      </Ready>
    </>
  );
}

function Material({ of }: { of: MaterialItemDto }) {
  const { Icon, name } = fileKind(of.mimeType);
  const { tone } = subjectArt(of.subjectName);
  const open = of.canDownload !== false;
  return (
    <button
      type="button"
      className="card task-card"
      disabled={!open}
      onClick={() => void openFile((o) => getStudentMaterialUrl(of.fileId, o))}
    >
      <span className="line">
        <span className={`goal-flag tone-${tone}`}>
          <Icon size={21} aria-hidden="true" />
        </span>
        <span className="row-sub">{of.subjectName}</span>
      </span>
      <b>{of.fileName}</b>
      <span className="muted small">
        {of.lessonTitle ? `К уроку «${of.lessonTitle}», ` : `${name}, `}
        {fmtDate(of.sharedAt)}, {fileSize(of.fileSizeBytes)}
      </span>
      {open && <Download size={20} aria-hidden="true" />}
    </button>
  );
}
