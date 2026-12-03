/**
 * Pairs start frames and end frames with video rows, the way a folder of pictures is laid out.
 *  - pairs:       row N: start N + end N
 *  - sharedStart: the first start picture for every row, one end picture each
 *  - sharedEnd:   the first end picture for every row, one start picture each
 *  - cascade:     one list; picture N is the start of row N and the end of row N-1, so N rows need N+1 pictures
 */
export type FrameMode = 'pairs' | 'sharedStart' | 'sharedEnd' | 'cascade';

/** A path, or a name with its stored path (uploads are renamed to a hash, the name keeps the order). */
export type FrameFile = string | { name: string; path: string };

export interface FrameSet {
  mode: FrameMode;
  starts?: FrameFile[];
  ends?: FrameFile[];
}

export interface FramePlan {
  firstFrames: Record<string, string>;
  lastFrames: Record<string, string>;
  warnings: string[];
}

const nameOf = (f: FrameFile) => (typeof f === 'string' ? f : f.name);
const pathOf = (f: FrameFile) => (typeof f === 'string' ? f : f.path);

function ordered(list: FrameFile[] | undefined): string[] {
  return [...(list ?? [])]
    .sort((a, b) => nameOf(a).split(/[\\/]/).pop()!.localeCompare(nameOf(b).split(/[\\/]/).pop()!, undefined, { numeric: true, sensitivity: 'base' }))
    .map(pathOf);
}

export function pairFrames(set: FrameSet, rows: number): FramePlan {
  const starts = ordered(set.starts);
  const ends = ordered(set.ends);
  const firstFrames: Record<string, string> = {};
  const lastFrames: Record<string, string> = {};
  const warnings: string[] = [];
  const need = (what: string, have: number, want: number) => {
    if (have < want) warnings.push(`Thiếu ảnh ${what}: có ${have}, cần ${want}. ${want - have} dòng cuối không có ảnh ${what}.`);
    else if (have > want) warnings.push(`Dư ảnh ${what}: có ${have}, chỉ dùng ${want}.`);
  };

  switch (set.mode) {
    case 'pairs':
      need('đầu', starts.length, rows);
      need('cuối', ends.length, rows);
      for (let i = 0; i < rows; i++) {
        if (starts[i]) firstFrames[i] = starts[i];
        if (ends[i]) lastFrames[i] = ends[i];
      }
      break;
    case 'sharedStart':
      if (!starts.length) warnings.push('Chưa có ảnh đầu dùng chung.');
      else if (starts.length > 1) warnings.push(`Có ${starts.length} ảnh đầu, chỉ dùng ảnh đầu tiên.`);
      need('cuối', ends.length, rows);
      for (let i = 0; i < rows; i++) {
        if (starts[0]) firstFrames[i] = starts[0];
        if (ends[i]) lastFrames[i] = ends[i];
      }
      break;
    case 'sharedEnd':
      if (!ends.length) warnings.push('Chưa có ảnh cuối dùng chung.');
      else if (ends.length > 1) warnings.push(`Có ${ends.length} ảnh cuối, chỉ dùng ảnh đầu tiên.`);
      need('đầu', starts.length, rows);
      for (let i = 0; i < rows; i++) {
        if (starts[i]) firstFrames[i] = starts[i];
        if (ends[0]) lastFrames[i] = ends[0];
      }
      break;
    case 'cascade':
      need('nối tiếp', starts.length, rows + 1);
      if (starts.length === rows) warnings.push('Cần thêm 1 ảnh dự phòng để cảnh cuối có khung cuối (N cảnh cần N+1 ảnh).');
      for (let i = 0; i < rows; i++) {
        if (starts[i]) firstFrames[i] = starts[i];
        if (starts[i + 1]) lastFrames[i] = starts[i + 1];
      }
      break;
  }
  return { firstFrames, lastFrames, warnings };
}
