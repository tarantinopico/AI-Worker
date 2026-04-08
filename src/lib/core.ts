export class VFS {
    key: string;
    root: any;

    constructor() {
        this.key = 'nh_vfs_v4';
        this.root = { type: 'folder', name: 'root', children: {}, created: Date.now() };
        this.load();
    }
    load() { try { const d = localStorage.getItem(this.key); if (d) this.root = JSON.parse(d); } catch(e){} }
    save() { try { localStorage.setItem(this.key, JSON.stringify(this.root)); return true; } catch(e){ return false; } }
    reset() { this.root = { type: 'folder', name: 'root', children: {}, created: Date.now() }; this.save(); }
    getStats() {
        const size = new Blob([localStorage.getItem(this.key) || '']).size;
        return `${size < 1024 ? size+'B' : (size/1024).toFixed(1)+'KB'}`;
    }
    resolveNode(pathStr: string, createParents = false) {
        const parts = pathStr.split('/').filter(Boolean);
        let current = this.root;
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            if (!current.children[part]) {
                if (createParents) current.children[part] = { type: 'folder', name: part, children: {}, created: Date.now() };
                else return null;
            }
            current = current.children[part];
            if (current.type !== 'folder' && i < parts.length - 1) return null;
        }
        return current;
    }
    read(pathStr: string) {
        const node = this.resolveNode(pathStr);
        if (!node) return { error: 'Cesta neexistuje' };
        if (node.type === 'folder') return { isFolder: true, children: node.children };
        return { content: node.content, ext: node.ext };
    }
    write(pathStr: string, content: string) {
        const parts = pathStr.split('/').filter(Boolean);
        if (!parts.length) return { error: 'Neplatná cesta' };
        const fileName = parts.pop()!;
        const dirNode = this.resolveNode(parts.join('/'), true);
        if (!dirNode || dirNode.type !== 'folder') return { error: 'Kolize v cestě' };
        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        dirNode.children[fileName] = { type: 'file', name: fileName, content, ext, created: Date.now(), modified: Date.now() };
        this.save();
        return { success: true };
    }
    mkdir(pathStr: string) {
        const node = this.resolveNode(pathStr, true);
        if (!node || node.type !== 'folder') return { error: 'Nelze vytvořit složku' };
        this.save();
        return { success: true };
    }
    delete(pathStr: string) {
        const parts = pathStr.split('/').filter(Boolean);
        if (!parts.length) return { error: 'Nelze smazat root' };
        const targetName = parts.pop()!;
        const dirNode = this.resolveNode(parts.join('/'));
        if (!dirNode || !dirNode.children[targetName]) return { error: 'Položka nenalezena' };
        delete dirNode.children[targetName];
        this.save();
        return { success: true };
    }
    generateTreeString(node = this.root, prefix = '') {
        let res = '';
        const entries = Object.entries(node.children || {}).sort((a: any, b: any) => {
            if (a[1].type !== b[1].type) return a[1].type === 'folder' ? -1 : 1;
            return a[0].localeCompare(b[0]);
        });
        for (const [name, item] of entries) {
            const typedItem = item as any;
            res += `${prefix}${name}${typedItem.type === 'folder' ? '/' : ''}\n`;
            if (typedItem.type === 'folder') res += this.generateTreeString(typedItem, prefix + '  ');
        }
        return res || '(prázdno)';
    }
    getAllFiles(node = this.root, currentPath = '') {
        let files: any[] = [];
        for (const [name, item] of Object.entries(node.children || {})) {
            const typedItem = item as any;
            const path = currentPath ? `${currentPath}/${name}` : name;
            if(typedItem.type === 'file') files.push({name, path, content: typedItem.content});
            else files = files.concat(this.getAllFiles(typedItem, path));
        }
        return files;
    }
}

export class ChatManager {
    key: string;
    chats: any[];
    currentId: string | null;

    constructor() {
        this.key = 'nh_chats_v4';
        this.chats = this.load();
        this.currentId = null;
        if(!this.chats.length) this.createNew();
        else this.currentId = this.chats[0].id;
    }
    load() { try { return JSON.parse(localStorage.getItem(this.key) || '[]'); } catch(e){ return []; } }
    save() { localStorage.setItem(this.key, JSON.stringify(this.chats)); }
    createNew() {
        const id = 'chat_' + Date.now();
        this.chats.unshift({ id, title: 'Nová relace', messages: [], updated: Date.now() });
        this.currentId = id;
        this.save();
        return id;
    }
    getCurrent() { return this.chats.find(c => c.id === this.currentId); }
    addMessage(role: string, content: string, meta: any = null) {
        const c = this.getCurrent();
        if(!c) return;
        const msg: any = { role, content, ts: Date.now() };
        if(meta) msg.meta = meta;
        c.messages.push(msg);
        c.updated = Date.now();
        this.save();
    }
    rename(id: string, newTitle: string) {
        const c = this.chats.find(x => x.id === id);
        if(c) { c.title = newTitle; this.save(); }
    }
    delete(id: string) {
        this.chats = this.chats.filter(c => c.id !== id);
        if(this.chats.length === 0) this.createNew();
        else if(this.currentId === id) this.currentId = this.chats[0].id;
        this.save();
    }
    clearAll() { this.chats = []; this.createNew(); }
}

export class AI {
    providers: any;
    selected: { provider: string, model: string };

    constructor() {
        this.providers = {
            groq: {
                label: 'Groq (Rychlé)', base: 'https://api.groq.com/openai/v1',
                models: [
                    {id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B'},
                    {id: 'mixtral-8x7b-32768', name: 'Mixtral 8x7B'},
                    {id: 'gemma2-9b-it', name: 'Gemma 2 9B'}
                ]
            },
            gemini: {
                label: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta',
                models: [
                    {id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash'},
                    {id: 'gemini-2.0-flash-exp', name: 'Gemini 2.0 Flash Exp'},
                    {id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro'}
                ]
            },
            nvidia: {
                label: 'NVIDIA NIM', base: 'https://integrate.api.nvidia.com/v1',
                models: [
                    { id: 'meta/llama-3.1-405b-instruct', name: 'Llama 3.1 405B' }, 
                    { id: 'meta/llama-3.1-70b-instruct', name: 'Llama 3.1 70B' }, 
                    { id: 'meta/llama-3.3-70b-instruct', name: 'Llama 3.3 70B' }, 
                    { id: 'qwen/qwen2.5-72b-instruct', name: 'Qwen 2.5 72B' }, 
                    { id: 'deepseek-ai/deepseek-r1', name: 'DeepSeek R1' }, 
                    { id: 'mistralai/mixtral-8x7b-instruct-v0.1', name: 'Mixtral 8x7B' }
                ]
            },
            mistral: {
                label: 'Mistral AI', base: 'https://api.mistral.ai/v1',
                models: [
                    {id: 'mistral-large-latest', name: 'Mistral Large'},
                    {id: 'codestral-latest', name: 'Codestral'}
                ]
            }
        };
        this.selected = { provider: 'groq', model: 'llama-3.3-70b-versatile' };
        try { const s = JSON.parse(localStorage.getItem('nh_ai_sel_v4') || 'null'); if(s) this.selected = s; } catch(e){}
    }

    getKey(provider: string) { return localStorage.getItem(`nh_key_${provider}`) || ''; }
    setKey(provider: string, key: string) { localStorage.setItem(`nh_key_${provider}`, key); }
    selectModel(provider: string, model: string) {
        this.selected = {provider, model};
        localStorage.setItem('nh_ai_sel_v4', JSON.stringify(this.selected));
    }
    getCurrentModelName() {
        const p = this.providers[this.selected.provider];
        const m = p?.models.find((x: any) => x.id === this.selected.model);
        return m ? m.name : 'Neznámý model';
    }

    async send(messages: any[], systemPrompt: string, onChunk: (chunk: string, accumulated: string) => void) {
        const p = this.selected.provider; const m = this.selected.model; const key = this.getKey(p);
        if(!key) throw new Error(`Chybí API klíč pro ${p}. Zadejte ho v Nastavení.`);

        const cleanMessages = messages.map(msg => ({ role: msg.role, content: msg.content }));
        let msgs = [{role: 'system', content: systemPrompt}, ...cleanMessages];

        if(p === 'gemini') return await this._gemini(this.providers.gemini.base, key, m, msgs, onChunk);
        return await this._openai(this.providers[p].base, key, m, msgs, onChunk);
    }

    async _openai(base: string, key: string, model: string, messages: any[], onChunk: (chunk: string, accumulated: string) => void) {
        const res = await fetch(`${base}/chat/completions`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
            body: JSON.stringify({ model, messages, stream: true, temperature: 0.5 })
        });
        if(!res.ok) throw new Error(await res.text());
        return this._readStream(res, onChunk, (data: string) => JSON.parse(data).choices[0]?.delta?.content || '');
    }

    async _gemini(base: string, key: string, model: string, messages: any[], onChunk: (chunk: string, accumulated: string) => void) {
        const contents = []; let curRole: string | null = null; let curParts: any[] = [];
        for (const m of messages) {
            const role = m.role === 'system' ? 'user' : (m.role === 'user' ? 'user' : 'model');
            const text = m.role === 'system' ? `[SYSTEM]: ${m.content}` : m.content;
            if (curRole && curRole !== role) { contents.push({role: curRole, parts: curParts}); curParts = []; }
            curRole = role; curParts.push({text});
        }
        if(curParts.length) contents.push({role: curRole, parts: curParts});

        const res = await fetch(`${base}/models/${model}:streamGenerateContent?key=${key}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents, generationConfig: { temperature: 0.5 } })
        });
        if(!res.ok) throw new Error(await res.text());
        
        let full = ''; const reader = res.body!.getReader(); const dec = new TextDecoder();
        while(true) {
            const {done, value} = await reader.read(); if(done) break;
            const chunkStr = dec.decode(value, {stream: true});
            const textMatches = [...chunkStr.matchAll(/"text"\s*:\s*"([^"]+)"/g)];
            for(const match of textMatches) {
                try { const t = JSON.parse(`"${match[1]}"`); full += t; onChunk(t, full); } catch(e){}
            }
        }
        return full;
    }

    async _readStream(res: Response, onChunk: (chunk: string, accumulated: string) => void, extractFn: (data: string) => string) {
        const reader = res.body!.getReader(); const dec = new TextDecoder(); let full = '', buf = '';
        while(true) {
            const {done, value} = await reader.read(); if(done) break;
            buf += dec.decode(value, {stream: true}); const lines = buf.split('\n'); buf = lines.pop() || '';
            for(const line of lines) {
                if(!line.trim().startsWith('data: ')) continue;
                const data = line.slice(6).trim(); if(data === '[DONE]') continue;
                try { const chunk = extractFn(data); if(chunk) { full += chunk; onChunk(chunk, full); } } catch(e){}
            }
        }
        return full;
    }

    async generateChatTitle(userText: string) {
        const p = this.selected.provider; const m = this.selected.model; const key = this.getKey(p);
        if(!key) return null;
        const msgs = [
            {role: 'system', content: 'You are an AI. Summarize the user message in a very short, catchy title (2-4 words) in Czech. Do not use quotes, punctuation or any extra text. Just the title.'},
            {role: 'user', content: userText}
        ];
        try {
            let title = '';
            if(p === 'gemini') title = await this._gemini(this.providers.gemini.base, key, m, msgs, ()=>{});
            else title = await this._openai(this.providers[p].base, key, m, msgs, ()=>{});
            return title.replace(/["']/g, '').trim();
        } catch(e) { return null; }
    }
}

export const vfs = new VFS();
export const chatManager = new ChatManager();
export const ai = new AI();
