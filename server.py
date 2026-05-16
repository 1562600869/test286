#!/usr/bin/env python3
import sqlite3
import json
import os
import urllib.parse
import datetime
import zipfile
import io
import struct
import zlib
from http.server import HTTPServer, BaseHTTPRequestHandler

DB_FILE = 'diary.db'
STATIC_DIR = 'static'

def init_db():
    conn = sqlite3.connect(DB_FILE)
    c = conn.cursor()
    c.execute('''CREATE TABLE IF NOT EXISTS diaries
                 (id INTEGER PRIMARY KEY AUTOINCREMENT,
                  date TEXT UNIQUE NOT NULL,
                  title TEXT NOT NULL,
                  content TEXT NOT NULL,
                  mood INTEGER NOT NULL,
                  weather TEXT NOT NULL,
                  tags TEXT NOT NULL,
                  created_at TEXT DEFAULT CURRENT_TIMESTAMP)''')
    c.execute('''CREATE VIRTUAL TABLE IF NOT EXISTS diaries_fts 
                 USING fts5(title, content, tags, content_rowid)''')
    c.execute('''CREATE TRIGGER IF NOT EXISTS diaries_after_insert 
                 AFTER INSERT ON diaries BEGIN
                 INSERT INTO diaries_fts(rowid, title, content, tags)
                 VALUES (new.id, new.title, new.content, new.tags);
                 END''')
    c.execute('''CREATE TRIGGER IF NOT EXISTS diaries_after_update 
                 AFTER UPDATE ON diaries BEGIN
                 UPDATE diaries_fts SET title=new.title, content=new.content, tags=new.tags
                 WHERE rowid=old.id;
                 END''')
    c.execute('''CREATE TRIGGER IF NOT EXISTS diaries_after_delete 
                 AFTER DELETE ON diaries BEGIN
                 DELETE FROM diaries_fts WHERE rowid=old.id;
                 END''')
    conn.commit()
    conn.close()

class SimpleZIP:
    def __init__(self):
        self.files = []
    
    def add_file(self, filename, content):
        self.files.append((filename, content.encode('utf-8')))
    
    def crc32(self, data):
        return zlib.crc32(data) & 0xFFFFFFFF
    
    def deflate(self, data):
        c = zlib.compressobj(zlib.Z_DEFAULT_COMPRESSION, zlib.DEFLATED, -15)
        return c.compress(data) + c.flush()
    
    def generate(self):
        result = bytearray()
        central_dir = bytearray()
        offset = 0
        
        for fname, content in self.files:
            compressed = self.deflate(content)
            crc = self.crc32(content)
            fname_bytes = fname.encode('utf-8')
            
            local = struct.pack('<IHHHHHIIIHH',
                0x04034b50, 20, 1 << 3, 8, 0, 0,
                0, 0, 0, len(fname_bytes), 0
            ) + fname_bytes
            
            result.extend(local)
            result.extend(compressed)
            
            dd = struct.pack('<IIII', 0x08074b50, crc, len(compressed), len(content))
            result.extend(dd)
            
            cd = struct.pack('<IHHHHHHIIIHHHHHII',
                0x02014b50, 20, 20, 1 << 3, 8, 0, 0,
                crc, len(compressed), len(content),
                len(fname_bytes), 0, 0, 0, 0, 0, offset
            ) + fname_bytes
            central_dir.extend(cd)
            
            offset += len(local) + len(compressed) + len(dd)
        
        eocd = struct.pack('<IHHHHIIH',
            0x06054b50, 0, 0,
            len(self.files), len(self.files),
            len(central_dir), offset, 0
        )
        
        result.extend(central_dir)
        result.extend(eocd)
        
        return bytes(result)

class DiaryHandler(BaseHTTPRequestHandler):
    def send_json(self, data, status=200):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))
    
    def send_html(self, content):
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(content.encode('utf-8'))
    
    def send_css(self, content):
        self.send_response(200)
        self.send_header('Content-Type', 'text/css; charset=utf-8')
        self.end_headers()
        self.wfile.write(content.encode('utf-8'))
    
    def send_js(self, content):
        self.send_response(200)
        self.send_header('Content-Type', 'application/javascript; charset=utf-8')
        self.end_headers()
        self.wfile.write(content.encode('utf-8'))
    
    def send_zip(self, content, filename):
        self.send_response(200)
        self.send_header('Content-Type', 'application/zip')
        self.send_header('Content-Disposition', f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(content)
    
    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()
    
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        
        if path == '/' or path == '':
            with open('index.html', 'r', encoding='utf-8') as f:
                self.send_html(f.read())
        elif path == '/style.css':
            with open('style.css', 'r', encoding='utf-8') as f:
                self.send_css(f.read())
        elif path == '/app.js':
            with open('app.js', 'r', encoding='utf-8') as f:
                self.send_js(f.read())
        elif path == '/api/diaries':
            self.get_diaries()
        elif path == '/api/diary':
            self.get_diary_by_date(parsed.query)
        elif path == '/api/stats':
            self.get_stats()
        elif path == '/api/calendar':
            self.get_calendar(parsed.query)
        elif path == '/api/search':
            self.search_diaries(parsed.query)
        elif path == '/api/export':
            self.export_diaries()
        elif path == '/api/recall':
            self.get_recall()
        else:
            self.send_json({'error': 'Not found'}, 404)
    
    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        
        if path == '/api/diary':
            self.create_diary()
        else:
            self.send_json({'error': 'Not found'}, 404)
    
    def do_PUT(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        
        if path.startswith('/api/diary/'):
            self.update_diary(path.split('/')[-1])
        else:
            self.send_json({'error': 'Not found'}, 404)
    
    def do_DELETE(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        
        if path.startswith('/api/diary/'):
            self.delete_diary(path.split('/')[-1])
        else:
            self.send_json({'error': 'Not found'}, 404)
    
    def get_request_body(self):
        content_length = int(self.headers.get('Content-Length', 0))
        return json.loads(self.rfile.read(content_length).decode('utf-8'))
    
    def get_diaries(self):
        conn = sqlite3.connect(DB_FILE)
        conn.row_factory = sqlite3.Row
        c = conn.cursor()
        c.execute('SELECT * FROM diaries ORDER BY date DESC LIMIT 30')
        diaries = [dict(row) for row in c.fetchall()]
        conn.close()
        self.send_json(diaries)
    
    def get_diary_by_date(self, query):
        params = urllib.parse.parse_qs(query)
        date = params.get('date', [None])[0]
        if not date:
            self.send_json({'error': 'Missing date'}, 400)
            return
        
        conn = sqlite3.connect(DB_FILE)
        conn.row_factory = sqlite3.Row
        c = conn.cursor()
        c.execute('SELECT * FROM diaries WHERE date = ?', (date,))
        row = c.fetchone()
        conn.close()
        
        if row:
            self.send_json(dict(row))
        else:
            self.send_json(None)
    
    def create_diary(self):
        data = self.get_request_body()
        required = ['date', 'title', 'content', 'mood', 'weather', 'tags']
        if not all(k in data for k in required):
            self.send_json({'error': 'Missing fields'}, 400)
            return
        
        conn = sqlite3.connect(DB_FILE)
        c = conn.cursor()
        try:
            c.execute('''INSERT INTO diaries (date, title, content, mood, weather, tags)
                         VALUES (?, ?, ?, ?, ?, ?)''',
                      (data['date'], data['title'], data['content'],
                       data['mood'], data['weather'], data['tags']))
            conn.commit()
            self.send_json({'id': c.lastrowid})
        except sqlite3.IntegrityError:
            conn.rollback()
            self.send_json({'error': 'Date already exists'}, 409)
        finally:
            conn.close()
    
    def update_diary(self, diary_id):
        data = self.get_request_body()
        conn = sqlite3.connect(DB_FILE)
        c = conn.cursor()
        c.execute('''UPDATE diaries 
                     SET title=?, content=?, mood=?, weather=?, tags=?
                     WHERE id=?''',
                  (data['title'], data['content'], data['mood'],
                   data['weather'], data['tags'], diary_id))
        conn.commit()
        conn.close()
        self.send_json({'success': True})
    
    def delete_diary(self, diary_id):
        conn = sqlite3.connect(DB_FILE)
        c = conn.cursor()
        c.execute('DELETE FROM diaries WHERE id=?', (diary_id,))
        conn.commit()
        conn.close()
        self.send_json({'success': True})
    
    def get_stats(self):
        params = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        year = params.get('year', [datetime.datetime.now().year])[0]
        month = params.get('month', [datetime.datetime.now().month])[0]
        
        conn = sqlite3.connect(DB_FILE)
        conn.row_factory = sqlite3.Row
        c = conn.cursor()
        
        c.execute('''SELECT date, mood FROM diaries 
                     WHERE strftime('%Y', date) = ? AND strftime('%m', date) = ?
                     ORDER BY date''', (str(year), f'{int(month):02d}'))
        mood_data = [dict(row) for row in c.fetchall()]
        
        c.execute('''SELECT mood, COUNT(*) as count FROM diaries
                     WHERE strftime('%Y', date) = ? AND strftime('%m', date) = ?
                     GROUP BY mood''', (str(year), f'{int(month):02d}'))
        mood_dist = [dict(row) for row in c.fetchall()]
        
        c.execute('SELECT tags FROM diaries')
        all_tags = []
        for row in c.fetchall():
            tags = row['tags'].split(',')
            all_tags.extend([t.strip() for t in tags if t.strip()])
        
        tag_freq = {}
        for tag in all_tags:
            tag_freq[tag] = tag_freq.get(tag, 0) + 1
        
        conn.close()
        self.send_json({
            'mood_data': mood_data,
            'mood_dist': mood_dist,
            'tags': tag_freq
        })
    
    def get_calendar(self, query):
        params = urllib.parse.parse_qs(query)
        year = params.get('year', [datetime.datetime.now().year])[0]
        month = params.get('month', [datetime.datetime.now().month])[0]
        
        conn = sqlite3.connect(DB_FILE)
        conn.row_factory = sqlite3.Row
        c = conn.cursor()
        c.execute('''SELECT date, mood FROM diaries 
                     WHERE strftime('%Y', date) = ? AND strftime('%m', date) = ?''',
                  (str(year), f'{int(month):02d}'))
        data = [dict(row) for row in c.fetchall()]
        conn.close()
        
        result = {row['date']: row['mood'] for row in data}
        self.send_json(result)
    
    def search_diaries(self, query):
        params = urllib.parse.parse_qs(query)
        q = params.get('q', [''])[0]
        
        conn = sqlite3.connect(DB_FILE)
        conn.row_factory = sqlite3.Row
        c = conn.cursor()
        c.execute('''SELECT d.* FROM diaries d
                     JOIN diaries_fts f ON d.id = f.rowid
                     WHERE diaries_fts MATCH ?
                     ORDER BY rank''', (q,))
        results = [dict(row) for row in c.fetchall()]
        conn.close()
        self.send_json(results)
    
    def export_diaries(self):
        conn = sqlite3.connect(DB_FILE)
        conn.row_factory = sqlite3.Row
        c = conn.cursor()
        c.execute('SELECT * FROM diaries ORDER BY date')
        diaries = [dict(row) for row in c.fetchall()]
        conn.close()
        
        zip_obj = SimpleZIP()
        for diary in diaries:
            content = f"""# {diary['title']}

日期: {diary['date']}
心情: {'⭐' * diary['mood']}
天气: {diary['weather']}
标签: {diary['tags']}

---

{diary['content']}
"""
            zip_obj.add_file(f"{diary['date']}.md", content)
        
        self.send_zip(zip_obj.generate(), 'diaries.zip')
    
    def get_recall(self):
        today = datetime.datetime.now()
        recalls = {}
        
        conn = sqlite3.connect(DB_FILE)
        conn.row_factory = sqlite3.Row
        c = conn.cursor()
        
        for years_ago in [1, 2]:
            try:
                target_date = today.replace(year=today.year - years_ago).strftime('%Y-%m-%d')
                c.execute('SELECT * FROM diaries WHERE date = ?', (target_date,))
                row = c.fetchone()
                if row:
                    recalls[f'{years_ago}年前'] = dict(row)
            except ValueError:
                pass
        
        conn.close()
        self.send_json(recalls)

def run(server_class=HTTPServer, handler_class=DiaryHandler, port=8080):
    init_db()
    server_address = ('', port)
    httpd = server_class(server_address, handler_class)
    print(f'服务器启动: http://localhost:{port}')
    httpd.serve_forever()

if __name__ == '__main__':
    run()