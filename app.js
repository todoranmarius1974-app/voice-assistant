// State Management
let mediaRecorder = null;
let audioChunks = [];
let recordingStartTime = null;
let timerInterval = null;
let recordings = [];
let useClaudeAPI = false;
let useCalendar = false;
let deferredPrompt = null;
let microphonePermissionGranted = false;

// Initialize app
document.addEventListener('DOMContentLoaded', () => {
    checkMicrophonePermission();
    loadRecordings();
    checkInstallability();
    
    // Service Worker for PWA
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js')
            .then(() => console.log('Service Worker registered'))
            .catch(err => console.log('Service Worker registration failed:', err));
    }
});

// Check microphone permission with better error handling
async function checkMicrophonePermission() {
    const micStatus = document.getElementById('micStatus');
    const micStatusText = document.getElementById('micStatusText');
    const recordButton = document.getElementById('recordButton');
    const errorBanner = document.getElementById('errorBanner');
    const errorMessage = document.getElementById('errorMessage');
    
    try {
        // Check if we're on HTTPS or localhost
        const isSecureContext = window.isSecureContext;
        
        if (!isSecureContext) {
            throw new Error('HTTPS_REQUIRED');
        }
        
        // Check if getUserMedia is supported
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            throw new Error('NOT_SUPPORTED');
        }
        
        // Try to get microphone access
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(track => track.stop());
        
        microphonePermissionGranted = true;
        micStatus.classList.add('active');
        micStatusText.textContent = 'Activ';
        recordButton.disabled = false;
        errorBanner.classList.remove('show');
        
        showToast('✅ Microfon activat');
        
    } catch (error) {
        console.error('Microphone error:', error);
        microphonePermissionGranted = false;
        micStatus.classList.add('error');
        micStatusText.textContent = 'Eroare';
        recordButton.disabled = true;
        
        let errorText = '';
        
        if (error.message === 'HTTPS_REQUIRED') {
            errorText = 'Aplicația necesită HTTPS pentru a accesa microfonul. Asigură-te că deschizi aplicația printr-un link HTTPS (nu file://).';
        } else if (error.message === 'NOT_SUPPORTED') {
            errorText = 'Browser-ul tău nu suportă înregistrarea audio. Încearcă Chrome sau Safari.';
        } else if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
            errorText = 'Acces la microfon refuzat. Te rog acordă permisiunea în setările browser-ului și reîmprospătează pagina.';
        } else if (error.name === 'NotFoundError') {
            errorText = 'Nu a fost găsit niciun microfon. Verifică dacă dispozitivul tău are microfon funcțional.';
        } else {
            errorText = `Eroare necunoscută: ${error.message}. Încearcă să reîncarci pagina sau folosește un alt browser.`;
        }
        
        errorMessage.textContent = errorText;
        errorBanner.classList.add('show');
    }
}

// Request microphone permission manually
async function requestMicPermission() {
    await checkMicrophonePermission();
}

// Toggle recording
async function toggleRecording() {
    if (!microphonePermissionGranted) {
        showToast('❌ Microfon inaccesibil. Verifică permisiunile.');
        await requestMicPermission();
        return;
    }
    
    if (!mediaRecorder || mediaRecorder.state === 'inactive') {
        await startRecording();
    } else {
        stopRecording();
    }
}

// Start recording
async function startRecording() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ 
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                sampleRate: 44100
            } 
        });
        
        // Try different MIME types for broader compatibility
        let mimeType = 'audio/webm';
        if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
            mimeType = 'audio/webm;codecs=opus';
        } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
            mimeType = 'audio/mp4';
        } else if (MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')) {
            mimeType = 'audio/ogg;codecs=opus';
        }
        
        mediaRecorder = new MediaRecorder(stream, { mimeType });
        audioChunks = [];
        
        mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                audioChunks.push(event.data);
            }
        };
        
        mediaRecorder.onstop = async () => {
            const audioBlob = new Blob(audioChunks, { type: mimeType });
            await saveRecording(audioBlob);
            stream.getTracks().forEach(track => track.stop());
        };
        
        mediaRecorder.onerror = (event) => {
            console.error('MediaRecorder error:', event);
            showToast('❌ Eroare la înregistrare');
            stopRecording();
        };
        
        mediaRecorder.start(100); // Collect data every 100ms
        recordingStartTime = Date.now();
        startTimer();
        
        document.getElementById('recordButton').classList.add('recording');
        document.getElementById('recordButton').textContent = '⏹️';
        document.getElementById('recordingSection').classList.add('recording');
        document.getElementById('waveform').classList.add('active');
        document.getElementById('recordLabel').textContent = 'Înregistrare în curs...';
        
        showToast('🎙️ Înregistrare începută');
        
    } catch (error) {
        console.error('Start recording error:', error);
        
        if (error.name === 'NotAllowedError') {
            showToast('❌ Permisiune refuzată. Acordă acces la microfon.');
        } else if (error.name === 'NotFoundError') {
            showToast('❌ Microfon negăsit');
        } else {
            showToast('❌ Eroare la pornirea înregistrării');
        }
    }
}

// Stop recording
function stopRecording() {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
        stopTimer();
        
        document.getElementById('recordButton').classList.remove('recording');
        document.getElementById('recordButton').textContent = '🎤';
        document.getElementById('recordingSection').classList.remove('recording');
        document.getElementById('waveform').classList.remove('active');
        document.getElementById('recordLabel').textContent = 'Apasă pentru a înregistra';
        document.getElementById('timer').textContent = '00:00';
        
        showToast('✅ Înregistrare salvată');
    }
}

// Timer functions
function startTimer() {
    timerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordingStartTime) / 1000);
        const minutes = Math.floor(elapsed / 60).toString().padStart(2, '0');
        const seconds = (elapsed % 60).toString().padStart(2, '0');
        document.getElementById('timer').textContent = `${minutes}:${seconds}`;
    }, 1000);
}

function stopTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}

// Save recording
async function saveRecording(audioBlob) {
    const duration = Math.floor((Date.now() - recordingStartTime) / 1000);
    const recording = {
        id: Date.now(),
        date: new Date().toISOString(),
        duration: duration,
        audioUrl: URL.createObjectURL(audioBlob),
        transcript: null,
        summary: null,
        tasks: [],
        processed: false
    };
    
    // Save to IndexedDB for persistence
    await saveToIndexedDB(recording, audioBlob);
    
    recordings.unshift(recording);
    saveToLocalStorage();
    renderRecordings();
    
    // Process with AI if enabled
    if (useClaudeAPI) {
        processWithAI(recording);
    }
}

// IndexedDB functions for storing audio blobs
function openDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('VoiceAssistantDB', 1);
        
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
        
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains('recordings')) {
                db.createObjectStore('recordings', { keyPath: 'id' });
            }
        };
    });
}

async function saveToIndexedDB(recording, audioBlob) {
    try {
        const db = await openDB();
        const transaction = db.transaction(['recordings'], 'readwrite');
        const store = transaction.objectStore('recordings');
        
        const data = {
            id: recording.id,
            audioBlob: audioBlob
        };
        
        store.put(data);
        
        return new Promise((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
    } catch (error) {
        console.error('IndexedDB save error:', error);
    }
}

async function loadAudioFromIndexedDB(id) {
    try {
        const db = await openDB();
        const transaction = db.transaction(['recordings'], 'readonly');
        const store = transaction.objectStore('recordings');
        const request = store.get(id);
        
        return new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    } catch (error) {
        console.error('IndexedDB load error:', error);
        return null;
    }
}

// Process with AI (Claude API)
async function processWithAI(recording) {
    showToast('🤖 Procesare cu AI...');
    
    try {
        // Simulated AI processing for demo
        // In production, this would call Claude API for transcription and analysis
        await new Promise(resolve => setTimeout(resolve, 2000));
        
        // Simulate transcription based on language
        const transcripts = {
            ro: "Aceasta este o transcriere simulată în limba română. Sistemul a detectat o discuție despre o întâlnire programată pentru mâine la ora 14:00 în sala de conferințe. Subiectele de discutat includ planificarea trimestrială și strategia de marketing.",
            en: "This is a simulated transcription in English. The system detected a discussion about a meeting scheduled for tomorrow at 2:00 PM in the conference room. Topics include quarterly planning and marketing strategy."
        };
        
        recording.transcript = transcripts.ro + "\n\n" + transcripts.en;
        recording.summary = "Discuție despre întâlnire și planificare strategică";
        recording.tasks = [
            "Pregătește agenda pentru întâlnirea de mâine",
            "Revizuiește planul trimestrial",
            "Adună datele pentru strategia de marketing",
            "Confirmă participarea echipei"
        ];
        recording.processed = true;
        
        saveToLocalStorage();
        renderRecordings();
        showToast('✨ Procesare completă!');
        
        // Create calendar event if enabled
        if (useCalendar) {
            createCalendarEvent(recording);
        }
        
    } catch (error) {
        console.error('AI processing error:', error);
        showToast('❌ Eroare la procesarea AI');
    }
}

// Create Google Calendar event (simulated)
function createCalendarEvent(recording) {
    // In production, this would integrate with Google Calendar API
    showToast('📅 Eveniment adăugat în calendar (demo)');
}

// Render recordings list
function renderRecordings() {
    const listContainer = document.getElementById('recordingsList');
    
    if (recordings.length === 0) {
        listContainer.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">📭</div>
                <p>Nicio înregistrare încă</p>
                <p style="font-size: 0.85rem; margin-top: 8px;">Începe prin a apăsa butonul de înregistrare</p>
            </div>
        `;
        return;
    }
    
    listContainer.innerHTML = recordings.map((rec, index) => {
        const date = new Date(rec.date);
        const dateStr = date.toLocaleDateString('ro-RO', { 
            day: '2-digit', 
            month: 'short', 
            hour: '2-digit', 
            minute: '2-digit' 
        });
        const minutes = Math.floor(rec.duration / 60);
        const seconds = rec.duration % 60;
        const durationStr = `${minutes}:${seconds.toString().padStart(2, '0')}`;
        
        return `
            <div class="recording-card" style="animation-delay: ${index * 0.1}s">
                <div class="recording-header">
                    <div class="recording-date">${dateStr}</div>
                    <div class="recording-duration">${durationStr}</div>
                </div>
                
                ${rec.summary ? `
                    <div class="recording-transcript">"${rec.summary}"</div>
                ` : ''}
                
                ${rec.tasks && rec.tasks.length > 0 ? `
                    <div style="margin: 10px 0; font-size: 0.85rem; color: var(--text-secondary);">
                        📋 ${rec.tasks.length} task${rec.tasks.length > 1 ? '-uri' : ''} detectat${rec.tasks.length > 1 ? 'e' : ''}
                    </div>
                ` : ''}
                
                <div class="recording-actions">
                    ${rec.audioUrl ? `
                        <button class="btn" onclick="playRecording(${rec.id})">▶️ Ascultă</button>
                    ` : ''}
                    ${rec.transcript ? `
                        <button class="btn" onclick="viewTranscript(${rec.id})">📝 Transcript</button>
                    ` : `
                        <button class="btn btn-primary" onclick="processRecording(${rec.id})">
                            ✨ Procesează AI
                        </button>
                    `}
                    <button class="btn" onclick="shareRecording(${rec.id})">📤 Share</button>
                    <button class="btn" onclick="deleteRecording(${rec.id})">🗑️</button>
                </div>
            </div>
        `;
    }).join('');
}

// Process specific recording
function processRecording(id) {
    const recording = recordings.find(r => r.id === id);
    if (recording) {
        processWithAI(recording);
    }
}

// Play recording
async function playRecording(id) {
    const recording = recordings.find(r => r.id === id);
    if (recording) {
        let audioUrl = recording.audioUrl;
        
        // If URL is not available, try to load from IndexedDB
        if (!audioUrl) {
            const data = await loadAudioFromIndexedDB(id);
            if (data && data.audioBlob) {
                audioUrl = URL.createObjectURL(data.audioBlob);
            }
        }
        
        if (audioUrl) {
            const audio = new Audio(audioUrl);
            audio.play();
            showToast('▶️ Redare înregistrare');
        } else {
            showToast('❌ Fișier audio indisponibil');
        }
    }
}

// View transcript
function viewTranscript(id) {
    const recording = recordings.find(r => r.id === id);
    if (recording && recording.transcript) {
        const modal = document.getElementById('transcriptModal');
        const modalBody = document.getElementById('modalBody');
        
        modalBody.innerHTML = `
            <div class="transcript-text">${recording.transcript}</div>
            ${recording.tasks && recording.tasks.length > 0 ? `
                <div style="margin-top: 20px;">
                    <h4 style="margin-bottom: 10px;">📋 Task-uri extrase:</h4>
                    <ul style="padding-left: 20px; color: var(--text-secondary);">
                        ${recording.tasks.map(task => `<li style="margin: 8px 0;">${task}</li>`).join('')}
                    </ul>
                </div>
            ` : ''}
            <button class="btn btn-primary" style="width: 100%; margin-top: 20px;" onclick="exportTranscript(${id})">
                📥 Exportă Transcript
            </button>
        `;
        
        modal.classList.add('active');
    }
}

// Close modal
function closeModal() {
    document.getElementById('transcriptModal').classList.remove('active');
}

// Export transcript
function exportTranscript(id) {
    const recording = recordings.find(r => r.id === id);
    if (recording && recording.transcript) {
        const text = `
Înregistrare: ${new Date(recording.date).toLocaleString('ro-RO')}
Durată: ${Math.floor(recording.duration / 60)}:${(recording.duration % 60).toString().padStart(2, '0')}

REZUMAT:
${recording.summary || 'N/A'}

TRANSCRIPT:
${recording.transcript}

TASK-URI:
${recording.tasks.map((task, i) => `${i + 1}. ${task}`).join('\n')}
        `.trim();
        
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `transcript_${recording.id}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        showToast('📥 Transcript exportat');
    }
}

// Share recording
async function shareRecording(id) {
    const recording = recordings.find(r => r.id === id);
    if (recording) {
        // Try Web Share API
        if (navigator.share) {
            try {
                const shareData = {
                    title: 'Înregistrare Vocală',
                    text: recording.summary || 'Înregistrare vocală de la ' + new Date(recording.date).toLocaleString('ro-RO')
                };
                
                // Try to include audio file if available
                const audioData = await loadAudioFromIndexedDB(id);
                if (audioData && audioData.audioBlob) {
                    const file = new File([audioData.audioBlob], `recording_${id}.webm`, { type: 'audio/webm' });
                    if (navigator.canShare && navigator.canShare({ files: [file] })) {
                        shareData.files = [file];
                    }
                }
                
                await navigator.share(shareData);
                showToast('📤 Înregistrare partajată');
            } catch (error) {
                if (error.name !== 'AbortError') {
                    console.error('Share error:', error);
                    showToast('❌ Eroare la partajare');
                }
            }
        } else {
            // Fallback: copy link or text to clipboard
            const text = recording.summary || 'Înregistrare vocală';
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                showToast('📋 Text copiat în clipboard');
            } else {
                showToast('ℹ️ Partajarea nu este suportată');
            }
        }
    }
}

// Delete recording
async function deleteRecording(id) {
    if (confirm('Sigur vrei să ștergi această înregistrare?')) {
        // Delete from IndexedDB
        try {
            const db = await openDB();
            const transaction = db.transaction(['recordings'], 'readwrite');
            const store = transaction.objectStore('recordings');
            store.delete(id);
        } catch (error) {
            console.error('Delete from IndexedDB error:', error);
        }
        
        // Delete from memory
        recordings = recordings.filter(r => r.id !== id);
        saveToLocalStorage();
        renderRecordings();
        showToast('🗑️ Înregistrare ștearsă');
    }
}

// Toggle API
function toggleAPI() {
    useClaudeAPI = !useClaudeAPI;
    const toggle = document.getElementById('apiToggle');
    const status = document.getElementById('aiStatus');
    const statusText = document.getElementById('aiStatusText');
    
    if (useClaudeAPI) {
        toggle.classList.add('active');
        status.classList.add('active');
        statusText.textContent = 'AI: Online';
        showToast('✅ Claude API activat');
    } else {
        toggle.classList.remove('active');
        status.classList.remove('active');
        statusText.textContent = 'AI: Offline';
        showToast('ℹ️ Claude API dezactivat');
    }
    
    localStorage.setItem('useClaudeAPI', useClaudeAPI);
}

// Toggle Calendar
function toggleCalendar() {
    useCalendar = !useCalendar;
    const toggle = document.getElementById('calendarToggle');
    
    if (useCalendar) {
        toggle.classList.add('active');
        showToast('📅 Sincronizare Calendar activată');
    } else {
        toggle.classList.remove('active');
        showToast('ℹ️ Sincronizare Calendar dezactivată');
    }
    
    localStorage.setItem('useCalendar', useCalendar);
}

// Local storage
function saveToLocalStorage() {
    const data = recordings.map(rec => ({
        id: rec.id,
        date: rec.date,
        duration: rec.duration,
        transcript: rec.transcript,
        summary: rec.summary,
        tasks: rec.tasks,
        processed: rec.processed
    }));
    localStorage.setItem('recordings', JSON.stringify(data));
}

function loadRecordings() {
    const saved = localStorage.getItem('recordings');
    if (saved) {
        try {
            const data = JSON.parse(saved);
            recordings = data.map(rec => ({
                ...rec,
                audioUrl: null // Will be loaded from IndexedDB when needed
            }));
            renderRecordings();
        } catch (error) {
            console.error('Load recordings error:', error);
        }
    }
    
    // Load settings
    useClaudeAPI = localStorage.getItem('useClaudeAPI') === 'true';
    useCalendar = localStorage.getItem('useCalendar') === 'true';
    
    if (useClaudeAPI) {
        document.getElementById('apiToggle').classList.add('active');
        document.getElementById('aiStatus').classList.add('active');
        document.getElementById('aiStatusText').textContent = 'AI: Online';
    }
    
    if (useCalendar) {
        document.getElementById('calendarToggle').classList.add('active');
    }
}

// Toast notification
function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    
    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}

// PWA Installation
function checkInstallability() {
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        document.getElementById('installPrompt').classList.add('show');
    });
    
    window.addEventListener('appinstalled', () => {
        showToast('✅ Aplicație instalată cu succes!');
        document.getElementById('installPrompt').classList.remove('show');
    });
}

async function installApp() {
    if (deferredPrompt) {
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        
        if (outcome === 'accepted') {
            showToast('✅ Aplicație instalată!');
        }
        
        deferredPrompt = null;
        document.getElementById('installPrompt').classList.remove('show');
    }
}

// Close modal on outside click
document.getElementById('transcriptModal').addEventListener('click', (e) => {
    if (e.target.id === 'transcriptModal') {
        closeModal();
    }
});

// Handle visibility change to stop recording if app goes to background
document.addEventListener('visibilitychange', () => {
    if (document.hidden && mediaRecorder && mediaRecorder.state === 'recording') {
        // Optionally stop recording when app goes to background
        // stopRecording();
    }
});
