import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import { createDirectClient } from '../dist/index.js';

// The academy's catalogue. Prices are not here: a director publishes them as sale versions.
const subjects = {
  SCHOOL_EDUCATION: {
    MATHEMATICS: 'Математика',
    'RUSSIAN-LITERATURE': 'Русский язык и литература',
    'ROMANIAN-LITERATURE': 'Румынский язык и литература',
    ENGLISH: 'Английский язык',
    HISTORY: 'История',
    CHEMISTRY: 'Химия',
    PHYSICS: 'Физика',
    GEOGRAPHY: 'География',
    INFORMATICS: 'Информатика',
    BIOLOGY: 'Биология',
  },
  FUTURE_SKILLS: {
    CPP: 'C++ for Beginners',
    PYTHON: 'Python for Beginners',
    'GAMEDEV-UNITY': 'GameDev: Unity + AI',
    'AI-LITERACY': 'AI Literacy & Prompt Engineering',
    'AI-APPS': 'AI App Development',
    'DATA-SCIENCE': 'Data Science for Beginners',
  },
};

const roleCodes = ['DIRECTOR', 'MANAGER', 'TEACHER', 'STUDENT', 'TECH_OPERATOR'];

export async function seedReferenceData(client) {
  try {
    const inserted = await client.$transaction(async (tx) => {
      let count = 0;
      for (const code of roleCodes) {
        // Native ON CONFLICT is atomic under concurrent seeds and never updates old IDs/timestamps.
        count += await tx.$executeRaw`
          INSERT INTO roles (id, code) VALUES (gen_random_uuid(), ${code}::"RoleCode")
          ON CONFLICT (code) DO NOTHING
        `;
      }
      for (const [category, names] of Object.entries(subjects))
        for (const [code, name] of Object.entries(names))
          count += await tx.$executeRaw`
            INSERT INTO subjects (id, code, name, category, updated_at)
            VALUES (gen_random_uuid(), ${code}, ${name}, ${category}::subject_category, now())
            ON CONFLICT (code) DO NOTHING
          `;
      return count;
    });
    return { ok: true, value: { inserted, roleCount: roleCodes.length } };
  } catch {
    return { ok: false, error: { code: 'REFERENCE_SEED_FAILED' } };
  }
}

async function main() {
  const connection = createDirectClient();
  if (!connection.ok) {
    console.error(`Seed configuration failed: ${connection.error.code}`);
    process.exitCode = 1;
    return;
  }
  try {
    const result = await seedReferenceData(connection.value);
    if (!result.ok) {
      console.error(result.error.code);
      process.exitCode = 1;
      return;
    }
    console.log(
      `Reference seed: ${result.value.roleCount} roles and the subject catalogue; ${result.value.inserted} inserted.`,
    );
  } finally {
    await connection.value.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch(() => {
    console.error('Seed initialization failed.');
    process.exitCode = 1;
  });
}
