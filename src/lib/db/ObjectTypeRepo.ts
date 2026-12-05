import type { SqlClient } from './SqlClient';
import type { ObjectType, PropertyDef, TemplateSet } from '../../types/domain';
import { parseTemplateSet } from '../editor/template';
import { newId, nowIso } from './ids';
import { guessTypeIcon } from '../icons/guessTypeIcon';

interface TypeRow {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  is_builtin: number;
  properties: string | null;
  template: string | null;
  created_at: string;
  updated_at: string;
}

function parseProperties(raw: string | null): PropertyDef[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PropertyDef[]) : [];
  } catch {
    return [];
  }
}

// Column `template`: NULL = never set (migration seeds defaults); '' = cleared.
function mapRow(r: TypeRow): ObjectType {
  return {
    id: r.id,
    name: r.name,
    icon: r.icon ?? guessTypeIcon(r.name),
    color: r.color,
    isBuiltin: r.is_builtin === 1,
    properties: parseProperties(r.properties),
    templates: parseTemplateSet(r.template),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export interface ObjectTypeRepo {
  findAll(): Promise<ObjectType[]>;
  findById(id: string): Promise<ObjectType | null>;
  create(input: { name: string; icon?: string | null; color?: string | null; properties?: PropertyDef[] }): Promise<ObjectType>;
  update(id: string, patch: { name?: string; icon?: string | null; color?: string | null; properties?: PropertyDef[] }): Promise<ObjectType>;
  /** Allowed on built-ins too — templates are content, not schema. */
  setTemplates(id: string, templates: TemplateSet | null): Promise<ObjectType>;
  delete(id: string): Promise<void>;
  countObjects(typeId: string): Promise<number>;
}

export function createObjectTypeRepo(db: SqlClient): ObjectTypeRepo {
  async function requireById(id: string): Promise<ObjectType> {
    const rows = await db.select<TypeRow>('SELECT * FROM object_types WHERE id = ?', [id]);
    if (!rows.length) throw new Error(`Object type not found: ${id}`);
    return mapRow(rows[0]);
  }
  return {
    async findAll() {
      const rows = await db.select<TypeRow>('SELECT * FROM object_types ORDER BY name');
      return rows.map(mapRow);
    },
    async findById(id) {
      const rows = await db.select<TypeRow>('SELECT * FROM object_types WHERE id = ?', [id]);
      return rows.length ? mapRow(rows[0]) : null;
    },
    async countObjects(typeId) {
      const rows = await db.select<{ c: number }>('SELECT COUNT(*) AS c FROM objects WHERE type_id = ?', [typeId]);
      return rows[0].c;
    },
    async create({ name, icon = null, color = null, properties = [] }) {
      const ts = nowIso();
      const id = newId();
      await db.execute(
        `INSERT INTO object_types (id, name, icon, color, is_builtin, properties, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
        [id, name, icon, color, JSON.stringify(properties), ts, ts],
      );
      return requireById(id);
    },
    async update(id, patch) {
      const current = await requireById(id);
      if (current.isBuiltin) throw new Error("Can't change a built-in type");
      const next = {
        name: patch.name ?? current.name,
        icon: patch.icon !== undefined ? patch.icon : current.icon,
        color: patch.color !== undefined ? patch.color : current.color,
        properties: patch.properties ?? current.properties,
      };
      await db.execute(
        'UPDATE object_types SET name = ?, icon = ?, color = ?, properties = ?, updated_at = ? WHERE id = ?',
        [next.name, next.icon, next.color, JSON.stringify(next.properties), nowIso(), id],
      );
      return requireById(id);
    },
    async setTemplates(id, templates) {
      await requireById(id);
      const keep = templates && templates.templates.length > 0 ? JSON.stringify(templates) : '';
      await db.execute('UPDATE object_types SET template = ?, updated_at = ? WHERE id = ?', [keep, nowIso(), id]);
      return requireById(id);
    },
    async delete(id) {
      const current = await requireById(id);
      if (current.isBuiltin) throw new Error("Can't delete a built-in type");
      const count = await this.countObjects(id);
      if (count > 0) throw new Error(`Can't delete a type that has ${count === 1 ? '1 object' : `${count} objects`}: move or delete them first`);
      await db.execute('DELETE FROM object_types WHERE id = ?', [id]);
    },
  };
}
