import { STATE_FILES, debouncedWriter, newId, readJson } from './store.ts';

export interface Character {
  id: string;
  name: string;
  /** Appearance / personality notes appended to prompts that mention @name. */
  notes: string;
  /** Voice description for video models that generate audio. */
  voice: string;
  /** Reference images (virtual paths, characters/…). */
  images: string[];
  createdAt: number;
}

export class CharacterLibrary {
  private items: Character[] = readJson<Character[]>(STATE_FILES.characters, []);
  private writer = debouncedWriter(STATE_FILES.characters, () => this.items);

  list() {
    return this.items;
  }

  get(id: string) {
    return this.items.find((c) => c.id === id);
  }

  findByName(name: string) {
    const key = name.toLowerCase();
    return this.items.find((c) => c.name.toLowerCase() === key);
  }

  upsert(input: Partial<Character> & { name: string }): Character {
    const name = input.name.trim().replace(/^@/, '');
    if (!/^[\p{L}\p{N}_-]+$/u.test(name)) throw new Error('Tên nhân vật chỉ gồm chữ, số, _ hoặc - (không dấu cách)');
    const clash = this.findByName(name);
    if (clash && clash.id !== input.id) throw new Error(`Đã có nhân vật tên @${name}`);
    let c = input.id ? this.get(input.id) : undefined;
    if (!c) {
      c = { id: newId(), name, notes: '', voice: '', images: [], createdAt: Date.now() };
      this.items.push(c);
    }
    c.name = name;
    if (input.notes !== undefined) c.notes = input.notes;
    if (input.voice !== undefined) c.voice = input.voice;
    if (input.images !== undefined) c.images = input.images;
    this.writer.schedule();
    return c;
  }

  remove(id: string) {
    this.items = this.items.filter((c) => c.id !== id);
    this.writer.schedule();
  }

  /**
   * Replaces @Name with Name and appends a short character sheet, so every scene describes the
   * character the same way. Returns the character reference images to attach.
   */
  expand(prompt: string, mentions: string[], opts: { withVoice: boolean }) {
    const used: Character[] = [];
    for (const m of mentions) {
      const c = this.findByName(m);
      if (c && !used.includes(c)) used.push(c);
    }
    if (!used.length) return { prompt, refs: [] as string[], ids: [] as string[] };
    let text = prompt;
    for (const c of used) text = text.replace(new RegExp(`@${escapeRe(c.name)}(?![\\p{L}\\p{N}_-])`, 'giu'), c.name);
    const sheet = used
      .map((c) => {
        const parts = [c.notes.trim()];
        if (opts.withVoice && c.voice.trim()) parts.push(`Voice: ${c.voice.trim()}`);
        const body = parts.filter(Boolean).join('. ');
        return body ? `${c.name}: ${body}` : '';
      })
      .filter(Boolean)
      .join(' | ');
    return {
      prompt: sheet ? `${text}\n\nCharacters — ${sheet}` : text,
      refs: used.flatMap((c) => c.images),
      ids: used.map((c) => c.id),
    };
  }

  flush() {
    return this.writer.flushNow();
  }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
