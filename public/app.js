

const socket = io(); 

const constraints = { video: true, audio: true };
let localStream = null;
let screenStream = null;
let peerConnection = null;
let dataChannel = null;
let currentRoomId = null;
let currentScreenSharer = null;
let isScreenSharing = false;
let isVideoMuted = false;
let isAudioMuted = false;


const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');
const startBtn = document.getElementById('startBtn');
const connectBtn = document.getElementById('connectBtn');
const hangupBtn = document.getElementById('hangupBtn');
const statusDiv = document.getElementById('status');
const roomInput = document.getElementById('roomInput');
const screenShareVideo = document.getElementById('screenShareVideo');
const startScreenBtn = document.getElementById('startScreenBtn');
const stopScreenBtn = document.getElementById('stopScreenBtn');
const screenShareStatus = document.getElementById('screenShareStatus');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const screenShareContainer = document.getElementById('screenShareContainer');
const muteVideoBtn = document.getElementById('muteVideoBtn');
const muteAudioBtn = document.getElementById('muteAudioBtn');

// ICE servers for NAT traversal
const iceServers = [
    { urls: ['stun:stun.l.google.com:19302'] },
    { urls: ['stun:stun1.l.google.com:19302'] }
];

// Event Listeners
startBtn.addEventListener('click', startWebcam);
connectBtn.addEventListener('click', joinRoom);
hangupBtn.addEventListener('click', hangup);
startScreenBtn.addEventListener('click', startScreenShare);
stopScreenBtn.addEventListener('click', stopScreenShare);
fullscreenBtn.addEventListener('click', toggleFullscreen);
muteVideoBtn.addEventListener('click', toggleVideoMute);
muteAudioBtn.addEventListener('click', toggleAudioMute);


socket.on('existing-users', handleExistingUsers);
socket.on('user-joined', handleUserJoined);
socket.on('offer', handleOffer);
socket.on('answer', handleAnswer);
socket.on('ice-candidate', handleIceCandidate);
socket.on('user-disconnected', handleUserDisconnected);
socket.on('screen-share-start', handleScreenShareStart);
socket.on('screen-share-stop', handleScreenShareStop);

document.addEventListener('DOMContentLoaded', () => {
    updateStatus('Ready! Click "Start Webcam" to begin.', 'info');
});

async function startWebcam() {
    try {
        updateStatus('Requesting camera and microphone...', 'info');
        localStream = await navigator.mediaDevices.getUserMedia(constraints);
        localVideo.srcObject = localStream;
        startBtn.disabled = true;
        connectBtn.disabled = false;
        updateStatus('Webcam started. Enter room ID and click "Join Room".', 'connected');
    } catch (error) {
        if (error.name === 'NotAllowedError') {
            handleError('Permission denied - allow camera/mic access', error);
        } else if (error.name === 'NotFoundError') {
            handleError('No camera or microphone found', error);
        } else {
            handleError('Failed to access media devices', error);
        }
    }
}



function joinRoom() {
    const roomId = roomInput.value.trim();
    if (!roomId) { updateStatus('Enter a room ID', 'error'); return; }
    if (!localStream) { updateStatus('Start webcam first', 'error'); return; }
    
    currentRoomId = roomId;
    socket.emit('join-room', roomId);
    updateStatus(`Joining room: ${roomId}...`, 'info');
    connectBtn.disabled = true;
    roomInput.disabled = true;
}

function handleExistingUsers(users) {
    if (users.length > 0) {
        updateStatus('Creating peer connection...', 'info');
        createOffer(users[0]);
    } else {
        updateStatus('✓ Joined. Waiting for another user...', 'connected');
    }
}

function handleUserJoined(data) {
    updateStatus('✓ User connected! Peer connection established.', 'connected');
}

function handleRemoteTrack(event) {
    const isScreenShare = event.track.kind === 'video' && 
        (event.track.label.includes('screen') || event.streams[0].id === 'screen');
    
    if (isScreenShare) {
        screenShareVideo.srcObject = event.streams[0];
        screenShareContainer.classList.add('active');
        screenShareStatus.textContent = '📺 Screen shared';
        screenShareStatus.classList.add('sharing');
    } else {
        remoteVideo.srcObject = event.streams[0];
    }
    updateStatus('✓ Connected! Streams received.', 'connected');
}


function setupPeerConnection() {
    peerConnection = new RTCPeerConnection({ iceServers });
    
    localStream.getTracks().forEach(track => {
        peerConnection.addTrack(track, localStream);
    });
    
    peerConnection.addEventListener('track', handleRemoteTrack);
    peerConnection.addEventListener('icecandidate', event => {
        if (event.candidate) {
            socket.emit('ice-candidate', { to: event.currentTarget.peerId, candidate: event.candidate });
        }
    });
    
    peerConnection.addEventListener('datachannel', event => setupDataChannel(event.channel));
    
    hangupBtn.disabled = false;
    muteVideoBtn.disabled = false;
    muteAudioBtn.disabled = false;
}

/**
 * Create and send offer
 */
async function createOffer(peerId) {
    try {
        if (!peerConnection) setupPeerConnection();
        peerConnection.peerId = peerId;
        
        dataChannel = peerConnection.createDataChannel('sync');
        setupDataChannel(dataChannel);
        
        const offer = await peerConnection.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
        await peerConnection.setLocalDescription(offer);
        socket.emit('offer', { to: peerId, offer });
        updateStatus('Creating connection...', 'info');
    } catch (error) {
        handleError('Offer failed', error);
    }
}

/**
 * Handle incoming offer
 */
async function handleOffer(data) {
    const { from, offer } = data;
    try {
        if (!peerConnection) setupPeerConnection();
        peerConnection.peerId = from;
        
        await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);
        socket.emit('answer', { to: from, answer });
        updateStatus('Connection established!', 'connected');
    } catch (error) {
        handleError('Offer handling failed', error);
    }
}

/**
 * Handle incoming answer
 */
async function handleAnswer(data) {
    try {
        if (peerConnection) {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));
            updateStatus('✓ Connected!', 'connected');
        }
    } catch (error) {
        handleError('Answer failed', error);
    }
}

/**
 * Handle incoming ICE candidate
 */
function handleIceCandidate(data) {
    if (peerConnection && data.candidate) {
        peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate))
            .catch(err => console.error('ICE error:', err));
    }
}

/**
 * Set up data channel
 */
function setupDataChannel(channel) {
    dataChannel = channel;
    dataChannel.addEventListener('open', () => console.log('Data channel open'));
    dataChannel.addEventListener('message', (e) => console.log('Message:', e.data));
}

/**
 * Handle user disconnect
 */
function handleUserDisconnected(userId) {
    if (peerConnection) peerConnection.close();
    peerConnection = null;
    remoteVideo.srcObject = null;
    updateStatus('Peer disconnected...', 'info');
}









/**
 * Hang up the call
 */
function hangup() {
    // Stop screen sharing if active
    if (isScreenSharing && currentScreenSharer === socket.id) {
        stopScreenShare();
    }

    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }

    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
        localStream = null;
    }

    if (screenStream) {
        screenStream.getTracks().forEach(track => track.stop());
        screenStream = null;
    }

    localVideo.srcObject = null;
    remoteVideo.srcObject = null;
    screenShareVideo.srcObject = null;
    currentRoomId = null;
    isScreenSharing = false;
    currentScreenSharer = null;

    startBtn.disabled = false;
    connectBtn.disabled = false;
    hangupBtn.disabled = true;
    startScreenBtn.disabled = false;
    stopScreenBtn.disabled = true;
    muteVideoBtn.disabled = true;
    muteAudioBtn.disabled = true;
    roomInput.disabled = false;

    // Reset mute states
    isVideoMuted = false;
    isAudioMuted = false;
    muteVideoBtn.classList.remove('muted');
    muteAudioBtn.classList.remove('muted');

    updateStatus('Disconnected. Click "Start Webcam" to reconnect.', 'info');
}

/**
 * Toggle video mute
 */
function toggleVideoMute() {
    if (!localStream) return;
    isVideoMuted = !isVideoMuted;
    localStream.getVideoTracks().forEach(t => t.enabled = !isVideoMuted);
    muteVideoBtn.classList.toggle('muted');
    muteVideoBtn.textContent = isVideoMuted ? '🎥 Unmute' : '🎥 Mute';
    updateStatus(isVideoMuted ? 'Video muted' : 'Video on', 'info');
}

/**
 * Toggle audio mute
 */
function toggleAudioMute() {
    if (!localStream) return;
    isAudioMuted = !isAudioMuted;
    localStream.getAudioTracks().forEach(t => t.enabled = !isAudioMuted);
    muteAudioBtn.classList.toggle('muted');
    muteAudioBtn.textContent = isAudioMuted ? '🎤 Unmute' : '🎤 Mute';
    updateStatus(isAudioMuted ? 'Audio muted' : 'Audio on', 'info');
}

/**
 * Handle errors
 */
function handleError(message, error) {
    console.error(message, error);
    updateStatus('✗ ' + message + ': ' + (error?.message || 'Unknown error'), 'error');
}

/**
 * Start screen sharing
 */
async function startScreenShare() {
    if (currentScreenSharer !== null) {
        updateStatus('✗ Someone is already sharing their screen', 'error');
        return;
    }

    try {
        updateStatus('Requesting screen to share...', 'info');
        screenStream = await navigator.mediaDevices.getDisplayMedia({
            video: { cursor: 'always' },
            audio: false
        });

        // Display screen on local video element
        screenShareVideo.srcObject = screenStream;

        // Show the screen share container
        document.getElementById('screenShareContainer').classList.add('active');

        // Add screen track to peer connection with special stream ID for identification
        const screenTrack = screenStream.getVideoTracks()[0];
        if (peerConnection && localStream) {
            // Create a new stream for the screen with a special ID
            const screenStreamForPeer = new MediaStream([screenTrack]);
            screenStreamForPeer.id = 'screen';
            const sender = peerConnection.addTrack(screenTrack, screenStreamForPeer);

            // Handle screen share stop (user clicks stop in browser dialog)
            screenTrack.onended = () => {
                stopScreenShare();
            };
        }

        isScreenSharing = true;
        currentScreenSharer = socket.id;
        startScreenBtn.disabled = true;
        stopScreenBtn.disabled = false;

        // Notify peers
        socket.emit('screen-share-start', {
            roomId: currentRoomId,
            userId: socket.id
        });

        updateStatus('✓ Screen sharing started', 'connected');
    } catch (error) {
        if (error.name === 'NotAllowedError') {
            updateStatus('Screen sharing was cancelled', 'info');
        } else {
            handleError('Failed to share screen', error);
        }
    }
}

/**
 * Stop screen sharing
 */
async function stopScreenShare() {
    if (!isScreenSharing || currentScreenSharer !== socket.id) {
        updateStatus('✗ You are not sharing the screen', 'error');
        return;
    }

    try {
        // Stop all screen tracks
        if (screenStream) {
            screenStream.getTracks().forEach(track => track.stop());
            screenStream = null;
        }

        // Remove screen track from peer connection
        if (peerConnection) {
            const senders = peerConnection.getSenders();
            senders.forEach(sender => {
                if (sender.track && sender.track.kind === 'video') {
                    peerConnection.removeTrack(sender);
                }
            });
        }

        // Clear screen video display
        screenShareVideo.srcObject = null;

        // Hide the screen share container
        document.getElementById('screenShareContainer').classList.remove('active');

        isScreenSharing = false;
        currentScreenSharer = null;
        startScreenBtn.disabled = false;
        stopScreenBtn.disabled = true;

        // Notify peers
        socket.emit('screen-share-stop', {
            roomId: currentRoomId,
            userId: socket.id
        });

        updateStatus('✓ Screen sharing stopped', 'info');
    } catch (error) {
        handleError('Failed to stop screen sharing', error);
    }
}

/**
 * Handle screen share started by peer
 */
function handleScreenShareStart(data) {
    currentScreenSharer = data.userId;
    screenShareStatus.textContent = '📺 Screen is being shared';
    screenShareStatus.classList.add('sharing');

    // Disable start button for other users
    if (data.userId !== socket.id) {
        startScreenBtn.disabled = true;
    }

    updateStatus('✓ Peer started screen sharing', 'info');
}

/**
 * Handle screen share stopped by peer
 */
function handleScreenShareStop(data) {
    currentScreenSharer = null;
    screenShareVideo.srcObject = null;
    document.getElementById('screenShareContainer').classList.remove('active');
    screenShareStatus.textContent = 'No one is sharing';
    screenShareStatus.classList.remove('sharing');

    // Re-enable start button
    startScreenBtn.disabled = false;
    stopScreenBtn.disabled = true;

    updateStatus('✓ Peer stopped screen sharing', 'info');
}

/**
 * Toggle fullscreen for screen sharing
 */
function toggleFullscreen() {
    if (!document.fullscreenElement) {
        // Request fullscreen
        if (screenShareContainer.requestFullscreen) {
            screenShareContainer.requestFullscreen().catch(err => {
                handleError(`Failed to enter fullscreen: ${err.message}`, err);
            });
        } else if (screenShareContainer.webkitRequestFullscreen) {
            // Safari
            screenShareContainer.webkitRequestFullscreen();
        } else if (screenShareContainer.mozRequestFullScreen) {
            // Firefox
            screenShareContainer.mozRequestFullScreen();
        } else if (screenShareContainer.msRequestFullscreen) {
            // IE/Edge
            screenShareContainer.msRequestFullscreen();
        }
    } else {
        // Exit fullscreen
        if (document.exitFullscreen) {
            document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
            // Safari
            document.webkitExitFullscreen();
        } else if (document.mozCancelFullScreen) {
            // Firefox
            document.mozCancelFullScreen();
        } else if (document.msExitFullscreen) {
            // IE/Edge
            document.msExitFullscreen();
        }
    }
}

/**
 * Update status message
 */
function updateStatus(message, type = 'info') {
    statusDiv.textContent = message;
    statusDiv.className = 'status';
    if (type === 'connected') {
        statusDiv.classList.add('connected');
    } else if (type === 'error') {
        statusDiv.classList.add('error');
    }
    console.log('[' + type.toUpperCase() + ']', message);
}
