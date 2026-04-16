import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { readState, writeState, getThread, setThread } from '../src/state';

const TEST_STATE_DIR = path.join(os.tmpdir(), '.samsaragpt-mcp-test-' + process.pid);
const TEST_STATE_FILE = path.join(TEST_STATE_DIR, 'state.json');

beforeEach(() => {
  fs.rmSync(TEST_STATE_DIR, { recursive: true, force: true });
});

afterAll(() => {
  fs.rmSync(TEST_STATE_DIR, { recursive: true, force: true });
});

describe('readState', () => {
  it('returns empty object when file does not exist', () => {
    expect(readState(TEST_STATE_FILE)).toEqual({});
  });

  it('returns empty object when file is malformed JSON', () => {
    fs.mkdirSync(TEST_STATE_DIR, { recursive: true });
    fs.writeFileSync(TEST_STATE_FILE, 'not-json');
    expect(readState(TEST_STATE_FILE)).toEqual({});
  });

  it('returns parsed state when file is valid', () => {
    fs.mkdirSync(TEST_STATE_DIR, { recursive: true });
    const data = { asst_123: 'thread_abc' };
    fs.writeFileSync(TEST_STATE_FILE, JSON.stringify(data));
    expect(readState(TEST_STATE_FILE)).toEqual(data);
  });
});

describe('writeState', () => {
  it('writes state atomically (file exists after write)', () => {
    const data = { asst_abc: 'thread_xyz' };
    writeState(TEST_STATE_FILE, data);
    const content = fs.readFileSync(TEST_STATE_FILE, 'utf-8');
    expect(JSON.parse(content)).toEqual(data);
  });

  it('creates parent directory if it does not exist', () => {
    const deepPath = path.join(TEST_STATE_DIR, 'subdir', 'state.json');
    writeState(deepPath, { asst_1: 'thread_1' });
    expect(fs.existsSync(deepPath)).toBe(true);
  });
});

describe('getThread / setThread', () => {
  it('returns undefined for unknown assistant', () => {
    expect(getThread(TEST_STATE_FILE, 'asst_unknown')).toBeUndefined();
  });

  it('round-trips thread_id through set then get', () => {
    setThread(TEST_STATE_FILE, 'asst_123', 'thread_abc');
    expect(getThread(TEST_STATE_FILE, 'asst_123')).toBe('thread_abc');
  });

  it('overwrites existing thread_id for same assistant', () => {
    setThread(TEST_STATE_FILE, 'asst_123', 'thread_old');
    setThread(TEST_STATE_FILE, 'asst_123', 'thread_new');
    expect(getThread(TEST_STATE_FILE, 'asst_123')).toBe('thread_new');
  });

  it('removes assistant entry when thread_id is undefined', () => {
    setThread(TEST_STATE_FILE, 'asst_123', 'thread_abc');
    setThread(TEST_STATE_FILE, 'asst_123', undefined);
    expect(getThread(TEST_STATE_FILE, 'asst_123')).toBeUndefined();
  });
});
