"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_STATE_FILE = void 0;
exports.readState = readState;
exports.writeState = writeState;
exports.getThread = getThread;
exports.setThread = setThread;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const os = __importStar(require("os"));
exports.DEFAULT_STATE_FILE = path.join(os.homedir(), '.samsaragpt-mcp', 'state.json');
function readState(filePath = exports.DEFAULT_STATE_FILE) {
    try {
        const raw = fs.readFileSync(filePath, 'utf-8');
        return JSON.parse(raw);
    }
    catch (err) {
        if (err.code !== 'ENOENT') {
            console.error('[state] Failed to read state file, starting fresh:', err);
        }
        return {};
    }
}
function writeState(filePath = exports.DEFAULT_STATE_FILE, state) {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = filePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
}
function getThread(filePath = exports.DEFAULT_STATE_FILE, assistantId) {
    return readState(filePath)[assistantId];
}
function setThread(filePath = exports.DEFAULT_STATE_FILE, assistantId, threadId) {
    const state = readState(filePath);
    if (threadId === undefined) {
        delete state[assistantId];
    }
    else {
        state[assistantId] = threadId;
    }
    writeState(filePath, state);
}
//# sourceMappingURL=state.js.map