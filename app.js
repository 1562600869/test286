let encryptionPassword = '';
let currentDiaryId = null;
let calendarDate = new Date();

function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
}

function sha256(ascii) {
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let i, j;
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;
    let hash = [];
    const k = [];
    let primeCounter = 0;

    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
        if (!isComposite[candidate]) {
            for (i = 0; i < 313; i += candidate) {
                isComposite[i] = candidate;
            }
            hash[primeCounter] = (mathPow(candidate, .5) * maxWord) | 0;
            k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
        }
    }

    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (i = 0; i < ascii.length; i++) {
        j = ascii.charCodeAt(i);
        if (j >> 8) return;
        words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = ((asciiBitLength / maxWord) | 0);
    words[words.length] = (asciiBitLength);

    for (j = 0; j < words.length;) {
        const w = words.slice(j, j += 16);
        const oldHash = hash.slice(0);
        for (i = 0; i < 64; i++) {
            const w15 = w[i - 15], w2 = w[i - 2];
            const a = hash[0], e = hash[4];
            const temp1 = hash[7]
                + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
                + ((e & hash[5]) ^ ((~e) & hash[6]))
                + k[i]
                + (w[i] = (i < 16) ? w[i] : (
                    w[i - 16]
                    + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
                    + w[i - 7]
                    + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
                ) | 0);
            const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
                + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
            hash = [(temp1 + temp2) | 0].concat(hash);
            hash[4] = (hash[4] + temp1) | 0;
        }
        for (i = 0; i < 8; i++) {
            hash[i] = (hash[i] + oldHash[i]) | 0;
        }
    }

    for (i = 0; i < 8; i++) {
        for (j = 3; j + 1; j--) {
            const b = (hash[i] >> (j * 8)) & 255;
            result += (b < 16 ? 0 : '') + b.toString(16);
        }
    }
    return result;
}

function generateKeyStream(password, length) {
    let key = password;
    for (let i = 0; i < 100; i++) {
        key = sha256(key);
    }
    
    let keyStream = '';
    while (keyStream.length < length) {
        key = sha256(key);
        for (let i = 0; i < key.length; i += 2) {
            const byte = parseInt(key.substr(i, 2), 16);
            keyStream += String.fromCharCode(byte);
        }
    }
    return keyStream.substr(0, length);
}

function xorEncrypt(text, password) {
    const keyStream = generateKeyStream(password, text.length);
    let result = '';
    for (let i = 0; i < text.length; i++) {
        const charCode = text.charCodeAt(i) ^ keyStream.charCodeAt(i);
        result += String.fromCharCode(charCode);
    }
    return btoa(result);
}

function xorDecrypt(encrypted, password) {
    try {
        const decoded = atob(encrypted);
        const keyStream = generateKeyStream(password, decoded.length);
        let result = '';
        for (let i = 0; i < decoded.length; i++) {
            const charCode = decoded.charCodeAt(i) ^ keyStream.charCodeAt(i);
            result += String.fromCharCode(charCode);
        }
        return result;
    } catch (e) {
        return encrypted;
    }
}

function setPassword() {
    const input = document.getElementById('password');
    if (input.value) {
        encryptionPassword = input.value;
        alert('密码已设置！日记内容将以此密码加密存储。');
        loadDiaryList();
    } else {
        alert('请输入密码');
    }
}

function initTabs() {
    const tabs = document.querySelectorAll('.tab-btn');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const tabId = tab.dataset.tab;
            document.querySelectorAll('.tab-pane').forEach(pane => {
                pane.classList.remove('active');
            });
            document.getElementById(tabId).classList.add('active');
            
            if (tabId === 'calendar') {
                loadCalendar();
            } else if (tabId === 'stats') {
                initStatsSelects();
                loadStats();
            } else if (tabId === 'recall') {
                loadRecall();
            }
        });
    });
}

function initMoodStars() {
    const stars = document.querySelectorAll('.star');
    stars.forEach((star, index) => {
        star.addEventListener('click', () => {
            const mood = index + 1;
            document.getElementById('diary-mood').value = mood;
            updateStars(mood);
        });
        star.addEventListener('mouseenter', () => {
            updateStars(index + 1);
        });
    });
    
    document.querySelector('.mood-stars').addEventListener('mouseleave', () => {
        const currentMood = parseInt(document.getElementById('diary-mood').value);
        updateStars(currentMood);
    });
    
    updateStars(3);
}

function updateStars(mood) {
    const stars = document.querySelectorAll('.star');
    stars.forEach((star, index) => {
        star.classList.toggle('active', index < mood);
    });
}

function getMoodEmoji(mood) {
    const emojis = ['😢', '😔', '😐', '😊', '😄'];
    return emojis[mood - 1] || '😐';
}

async function saveDiary() {
    const date = document.getElementById('diary-date').value;
    const title = document.getElementById('diary-title').value;
    let content = document.getElementById('diary-content').value;
    const mood = document.getElementById('diary-mood').value;
    const weather = document.getElementById('diary-weather').value;
    const tags = document.getElementById('diary-tags').value;
    
    if (!date || !title || !content) {
        alert('请填写日期、标题和内容');
        return;
    }
    
    if (encryptionPassword) {
        content = xorEncrypt(content, encryptionPassword);
    }
    
    const data = { date, title, content, mood: parseInt(mood), weather, tags };
    
    try {
        let response;
        if (currentDiaryId) {
            response = await fetch(`/api/diary/${currentDiaryId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
        } else {
            response = await fetch('/api/diary', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
        }
        
        const result = await response.json();
        if (result.error) {
            alert(result.error);
        } else {
            alert('日记保存成功！');
            clearForm();
            loadDiaryList();
        }
    } catch (e) {
        console.error('保存失败', e);
        alert('保存失败');
    }
}

async function deleteDiary() {
    if (!currentDiaryId || !confirm('确定要删除这篇日记吗？')) return;
    
    try {
        await fetch(`/api/diary/${currentDiaryId}`, { method: 'DELETE' });
        alert('删除成功！');
        clearForm();
        loadDiaryList();
    } catch (e) {
        alert('删除失败');
    }
}

function clearForm() {
    document.getElementById('diary-date').value = new Date().toISOString().split('T')[0];
    document.getElementById('diary-title').value = '';
    document.getElementById('diary-content').value = '';
    document.getElementById('diary-mood').value = 3;
    document.getElementById('diary-tags').value = '';
    updateStars(3);
    currentDiaryId = null;
    document.getElementById('btn-delete').style.display = 'none';
}

async function loadDiaryList() {
    try {
        const response = await fetch('/api/diaries');
        const diaries = await response.json();
        
        const container = document.getElementById('diary-list-container');
        container.innerHTML = diaries.map(diary => {
            let content = diary.content;
            if (encryptionPassword) {
                content = xorDecrypt(content, encryptionPassword);
            }
            return `
                <div class="diary-item" onclick="loadDiary('${diary.date}')">
                    <div class="diary-item-header">
                        <span class="diary-item-date">${diary.date}</span>
                        <span class="diary-item-mood">${getMoodEmoji(diary.mood)} ${diary.weather}</span>
                    </div>
                    <div class="diary-item-title">${diary.title}</div>
                    <div class="diary-item-preview">${content.substring(0, 100)}...</div>
                    <div class="diary-item-tags">
                        ${diary.tags.split(',').filter(t => t.trim()).map(tag => 
                            `<span class="diary-tag">${tag.trim()}</span>`
                        ).join('')}
                    </div>
                </div>
            `;
        }).join('');
    } catch (e) {
        console.error('加载日记列表失败', e);
    }
}

async function loadDiary(date) {
    try {
        const response = await fetch(`/api/diary?date=${date}`);
        const diary = await response.json();
        
        if (diary) {
            currentDiaryId = diary.id;
            document.getElementById('diary-date').value = diary.date;
            document.getElementById('diary-title').value = diary.title;
            
            let content = diary.content;
            if (encryptionPassword) {
                content = xorDecrypt(content, encryptionPassword);
            }
            document.getElementById('diary-content').value = content;
            
            document.getElementById('diary-mood').value = diary.mood;
            updateStars(diary.mood);
            document.getElementById('diary-weather').value = diary.weather;
            document.getElementById('diary-tags').value = diary.tags;
            document.getElementById('btn-delete').style.display = 'block';
        }
    } catch (e) {
        console.error('加载日记失败', e);
    }
}

async function loadCalendar() {
    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();
    
    const monthNames = ['一月', '二月', '三月', '四月', '五月', '六月', 
                       '七月', '八月', '九月', '十月', '十一月', '十二月'];
    document.getElementById('calendar-title').textContent = `${year}年${monthNames[month]}`;
    
    try {
        const response = await fetch(`/api/calendar?year=${year}&month=${month + 1}`);
        const calendarData = await response.json();
        
        renderCalendar(year, month, calendarData);
    } catch (e) {
        console.error('加载日历失败', e);
    }
}

function renderCalendar(year, month, calendarData) {
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const startDay = firstDay.getDay();
    
    const grid = document.getElementById('calendar-grid');
    grid.innerHTML = '';
    
    const dayNames = ['日', '一', '二', '三', '四', '五', '六'];
    dayNames.forEach(name => {
        const header = document.createElement('div');
        header.className = 'calendar-day-header';
        header.textContent = name;
        grid.appendChild(header);
    });
    
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startDay - 1; i >= 0; i--) {
        const day = createCalendarDay(prevMonthLastDay - i, 'other-month');
        grid.appendChild(day);
    }
    
    const today = new Date();
    for (let i = 1; i <= lastDay.getDate(); i++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
        const day = createCalendarDay(i, '');
        
        if (calendarData[dateStr]) {
            day.classList.add('has-diary', `mood-${calendarData[dateStr]}`);
            day.onclick = () => {
                loadDiary(dateStr);
                document.querySelector('[data-tab="editor"]').click();
            };
        }
        
        if (year === today.getFullYear() && month === today.getMonth() && i === today.getDate()) {
            day.classList.add('today');
        }
        
        grid.appendChild(day);
    }
    
    const remainingDays = 42 - (startDay + lastDay.getDate());
    for (let i = 1; i <= remainingDays; i++) {
        const day = createCalendarDay(i, 'other-month');
        grid.appendChild(day);
    }
}

function createCalendarDay(day, className) {
    const div = document.createElement('div');
    div.className = `calendar-day ${className}`;
    div.textContent = day;
    return div;
}

function prevMonth() {
    calendarDate.setMonth(calendarDate.getMonth() - 1);
    loadCalendar();
}

function nextMonth() {
    calendarDate.setMonth(calendarDate.getMonth() + 1);
    loadCalendar();
}

function initStatsSelects() {
    const yearSelect = document.getElementById('stats-year');
    const monthSelect = document.getElementById('stats-month');
    
    const currentYear = new Date().getFullYear();
    yearSelect.innerHTML = '';
    for (let y = currentYear - 5; y <= currentYear + 1; y++) {
        const option = document.createElement('option');
        option.value = y;
        option.textContent = y + '年';
        yearSelect.appendChild(option);
    }
    yearSelect.value = currentYear;
    
    monthSelect.innerHTML = '';
    for (let m = 1; m <= 12; m++) {
        const option = document.createElement('option');
        option.value = m;
        option.textContent = m + '月';
        monthSelect.appendChild(option);
    }
    monthSelect.value = new Date().getMonth() + 1;
}

async function loadStats() {
    const year = document.getElementById('stats-year').value;
    const month = document.getElementById('stats-month').value;
    
    try {
        const response = await fetch(`/api/stats?year=${year}&month=${month}`);
        const stats = await response.json();
        
        drawMoodChart(stats.mood_data);
        updatePieChart(stats.mood_dist);
        updateTagCloud(stats.tags);
    } catch (e) {
        console.error('加载统计失败', e);
    }
}

function drawMoodChart(moodData) {
    const canvas = document.getElementById('mood-chart');
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    
    ctx.clearRect(0, 0, width, height);
    
    if (moodData.length === 0) {
        ctx.fillStyle = '#999';
        ctx.font = '16px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('暂无数据', width / 2, height / 2);
        return;
    }
    
    const padding = 50;
    const chartWidth = width - padding * 2;
    const chartHeight = height - padding * 2;
    
    ctx.strokeStyle = '#e9ecef';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 5; i++) {
        const y = padding + chartHeight - (i - 1) * (chartHeight / 4);
        ctx.beginPath();
        ctx.moveTo(padding, y);
        ctx.lineTo(width - padding, y);
        ctx.stroke();
        
        ctx.fillStyle = '#999';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(i.toString(), padding - 10, y + 4);
    }
    
    const colors = ['#ff6b6b', '#ffa502', '#ffd93d', '#a8e6cf', '#00b894'];
    
    ctx.beginPath();
    moodData.forEach((item, index) => {
        const x = padding + (index / (moodData.length - 1 || 1)) * chartWidth;
        const y = padding + chartHeight - (item.mood - 1) * (chartHeight / 4);
        
        if (index === 0) {
            ctx.moveTo(x, y);
        } else {
            ctx.lineTo(x, y);
        }
    });
    ctx.strokeStyle = '#667eea';
    ctx.lineWidth = 3;
    ctx.stroke();
    
    moodData.forEach((item, index) => {
        const x = padding + (index / (moodData.length - 1 || 1)) * chartWidth;
        const y = padding + chartHeight - (item.mood - 1) * (chartHeight / 4);
        
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fillStyle = colors[item.mood - 1];
        ctx.fill();
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2;
        ctx.stroke();
    });
}

function updatePieChart(moodDist) {
    const pieChart = document.getElementById('mood-pie');
    const legend = document.getElementById('pie-legend');
    
    const total = moodDist.reduce((sum, item) => sum + item.count, 0);
    
    if (total === 0) {
        pieChart.style.background = '#e9ecef';
        legend.innerHTML = '<div style="text-align:center;color:#999;">暂无数据</div>';
        return;
    }
    
    const colors = {
        1: '#ff6b6b',
        2: '#ffa502',
        3: '#ffd93d',
        4: '#a8e6cf',
        5: '#00b894'
    };
    
    const moodNames = {
        1: '心情差',
        2: '不太好',
        3: '一般般',
        4: '还不错',
        5: '非常好'
    };
    
    moodDist.sort((a, b) => a.mood - b.mood);
    
    let currentAngle = 0;
    const gradientParts = [];
    
    moodDist.forEach(item => {
        const percentage = (item.count / total) * 100;
        const startAngle = currentAngle;
        currentAngle += (item.count / total) * 360;
        const endAngle = currentAngle;
        
        gradientParts.push(`${colors[item.mood]} ${startAngle}deg ${endAngle}deg`);
    });
    
    if (gradientParts.length > 0) {
        pieChart.style.background = `conic-gradient(${gradientParts.join(', ')})`;
    }
    
    legend.innerHTML = moodDist.map(item => `
        <div class="pie-legend-item">
            <span class="pie-legend-color" style="background:${colors[item.mood]}"></span>
            ${moodNames[item.mood]}: ${item.count}天 (${((item.count / total) * 100).toFixed(1)}%)
        </div>
    `).join('');
}

function updateTagCloud(tags) {
    const cloud = document.getElementById('tag-cloud');
    const tagList = Object.entries(tags).sort((a, b) => b[1] - a[1]);
    
    if (tagList.length === 0) {
        cloud.innerHTML = '<div style="text-align:center;color:#999;">暂无标签</div>';
        return;
    }
    
    const maxCount = Math.max(...tagList.map(t => t[1]));
    const colors = ['#667eea', '#764ba2', '#00b894', '#00cec9', '#ff6b6b', '#ffa502', '#ffd93d'];
    
    cloud.innerHTML = tagList.map(([tag, count], index) => {
        const size = 12 + (count / maxCount) * 16;
        const color = colors[index % colors.length];
        return `<span class="tag-cloud-item" style="font-size:${size}px;background:${color}">${tag}</span>`;
    }).join('');
}

async function searchDiaries() {
    const query = document.getElementById('search-input').value.trim();
    const resultsDiv = document.getElementById('search-results');
    
    if (!query) {
        resultsDiv.innerHTML = '';
        return;
    }
    
    if (encryptionPassword) {
        resultsDiv.innerHTML = '<div class="recall-empty" style="color:#667eea;">🔒 已启用端到端加密，全文搜索不可用</div>';
        return;
    }
    
    try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const results = await response.json();
        
        if (results.length === 0) {
            resultsDiv.innerHTML = '<div class="recall-empty">未找到相关日记</div>';
            return;
        }
        
        resultsDiv.innerHTML = results.map(diary => {
            return `
                <div class="search-result-item" onclick="loadDiary('${diary.date}');document.querySelector('[data-tab=editor]').click()">
                    <div class="search-result-title">${diary.title}</div>
                    <div class="search-result-date">${diary.date} ${diary.weather} ${getMoodEmoji(diary.mood)}</div>
                    <div class="search-result-preview">${diary.content.substring(0, 150)}...</div>
                </div>
            `;
        }).join('');
    } catch (e) {
        console.error('搜索失败', e);
    }
}

async function loadRecall() {
    const container = document.getElementById('recall-container');
    
    try {
        const response = await fetch('/api/recall');
        const recalls = await response.json();
        
        if (Object.keys(recalls).length === 0) {
            container.innerHTML = '<div class="recall-empty">⏳ 去年和前年的今天还没有写日记哦</div>';
            return;
        }
        
        container.innerHTML = Object.entries(recalls).map(([title, diary]) => {
            let content = diary.content;
            if (encryptionPassword) {
                content = xorDecrypt(content, encryptionPassword);
            }
            return `
                <div class="recall-card">
                    <div class="recall-title">${title}</div>
                    <div class="recall-date">${diary.date} ${diary.weather} ${getMoodEmoji(diary.mood)}</div>
                    <div class="recall-content">${diary.title}</div>
                    <div class="recall-content" style="margin-top:15px;font-size:15px;opacity:0.9;">
                        ${content.replace(/\n/g, '<br>')}
                    </div>
                    <div class="recall-meta">
                        <span>心情: ${'⭐'.repeat(diary.mood)}</span>
                        <span>标签: ${diary.tags}</span>
                    </div>
                </div>
            `;
        }).join('');
    } catch (e) {
        console.error('加载回顾失败', e);
        container.innerHTML = '<div class="recall-empty">加载失败</div>';
    }
}

function exportDiaries() {
    window.location.href = '/api/export';
}

function init() {
    document.getElementById('diary-date').value = new Date().toISOString().split('T')[0];
    initTabs();
    initMoodStars();
    loadDiaryList();
}

document.addEventListener('DOMContentLoaded', init);
