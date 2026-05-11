import { searchTavily } from '../../../lib/intelligence/tavily-client';

jest.mock('https', () => {
  const EventEmitter = require('events');
  return {
    request: (_opts: unknown, cb: (res: unknown) => void) => {
      const res = new EventEmitter();
      (res as any).statusCode = 200;
      cb(res);
      res.emit('data', Buffer.from(JSON.stringify({ results: [{ title: 'T', url: 'u', content: 'c' }] })));
      res.emit('end');
      const req = new EventEmitter();
      req.write = jest.fn();
      req.end = jest.fn();
      return req;
    },
  };
});

it('calls log with search query and result count when log is provided', async () => {
  const log = jest.fn();
  await searchTavily('Acme Corp', 'fake-key', log);
  expect(log).toHaveBeenCalledWith('info', expect.stringContaining('Acme Corp'));
  expect(log).toHaveBeenCalledWith('info', expect.stringContaining('1 result'));
});

it('does not throw when log is omitted', async () => {
  await expect(searchTavily('Acme Corp', 'fake-key')).resolves.toBeDefined();
});
