/**
 * METEOR MASTER SCRIPT - VERSION 40.0 (STRICT COMPLETE)
 * ALGORITHM: INTEREST-BASED FILTERING + NEWEST-FIRST FLASH
 * ALL ORIGINAL FEATURES PRESERVED
 */

// 1. DATABASE & STATE CONFIGURATION
const SUPABASE_URL = 'https://croyxovophlclsqqgrow.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNyb3l4b3ZvcGhsY2xzcXFncm93Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcxNzAxMjcsImV4cCI6MjA4Mjc0NjEyN30.deF0zIC0go6go0h88cpOBZlfQ9kITu9sjJSqg2wVM1A';
const meteorSupabase = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let CURRENT_USER_ID = localStorage.getItem('meteor_forced_id'); 
let activeVideoId = null;
let watchStartTime = 0;

let seenVideos = (JSON.parse(localStorage.getItem('meteor_seen_history')) || []);
let likedVideos = (JSON.parse(localStorage.getItem('meteor_liked_videos')) || []);
let dislikedVideos = (JSON.parse(localStorage.getItem('meteor_disliked_videos')) || []);
let rejectedInterests = (JSON.parse(localStorage.getItem('meteor_rejected_interests')) || []);

// 2. INITIALIZATION
window.addEventListener('DOMContentLoaded', () => {
    // Auth Check
    if (localStorage.getItem('meteor_logged_in') === 'true' && CURRENT_USER_ID && CURRENT_USER_ID !== "undefined") {
        const authOverlay = document.getElementById('auth-overlay');
        if (authOverlay) authOverlay.style.display = 'none';
        setupUserIdentity(); 
        initRealtimeSubs();
    } else {
        const authOverlay = document.getElementById('auth-overlay');
        if (authOverlay) authOverlay.style.display = 'flex';
    }
    
    setupCommentDrawer();

    // Nav Bindings
    const tabs = ['flash', 'home', 'history', 'analytics'];
    tabs.forEach(tab => {
        const btn = document.getElementById(`nav-${tab}`);
        if (btn) btn.onclick = () => switchTab(tab);
    });

    // Modal/Button Bindings
    const uploadBtn = document.getElementById('upload-trigger-btn');
    if (uploadBtn) uploadBtn.onclick = (e) => { e.stopPropagation(); toggleUploadModal(); };
    
    const execLogin = document.getElementById('execute-login');
    if (execLogin) execLogin.onclick = (e) => loginUser(e);
    
    const execReg = document.getElementById('execute-register');
    if (execReg) execReg.onclick = (e) => registerUser(e);

    const execUpload = document.getElementById('execute-upload');
    if (execUpload) execUpload.onclick = (e) => handleUpload(e);

    switchTab('home'); 
});

// 3. NAVIGATION ENGINE
async function switchTab(tab) {
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    const currentBtn = document.getElementById(`nav-${tab}`);
    if (currentBtn) currentBtn.classList.add('active');

    const grid = document.getElementById('video-grid');
    const flash = document.getElementById('flash-player-feed');
    const history = document.getElementById('history-grid');
    const analytics = document.getElementById('analytics-screen');

    if (grid) grid.style.display = (tab === 'home') ? 'grid' : 'none';
    if (flash) flash.style.display = (tab === 'flash') ? 'flex' : 'none';
    if (history) history.style.display = (tab === 'history') ? 'grid' : 'none';
    if (analytics) analytics.style.display = (tab === 'analytics') ? 'block' : 'none';

    if (tab === 'home') loadVideos(false);
    if (tab === 'flash') loadVideos(true);
    if (tab === 'analytics') updateSubscriberCount();
}

// 4. THE CORE ENGINE (SCORING & INTEREST FILTERING)
async function loadVideos(isFlashMode) {
    const { data: allVideos } = await meteorSupabase.from('videos').select('*');
    if (!allVideos) return;

    const { data: channels } = await meteorSupabase.from('channels').select('*');
    const { data: allComments } = await meteorSupabase.from('comments').select('video_id');

    let subIds = [];
    if (CURRENT_USER_ID && CURRENT_USER_ID !== "undefined") {
        const { data: mySubs } = await meteorSupabase.from('subscriptions')
            .select('creator_id')
            .eq('follower_id', CURRENT_USER_ID);
        subIds = mySubs ? mySubs.map(s => String(s.creator_id)) : [];
    }

    // ALGORITHM: Filter out rejected interests
    let filteredVideos = allVideos.filter(v => !rejectedInterests.includes(v.category));

    const scoredVideos = filteredVideos.map(v => {
        const commentCount = allComments?.filter(c => String(c.video_id) === String(v.id)).length || 0;
        let score = (v.likes_count || 0) * 10 + (commentCount * 50);
        const ageInHours = (Date.now() - new Date(v.created_at).getTime()) / (1000 * 60 * 60);
        
        // NEWEST FIRST WEIGHTING
        if (ageInHours < 24) score += 5000;
        
        return { ...v, meteorScore: score, totalComms: commentCount };
    });

    // FLASH SORT: Strictly Newest First | HOME SORT: Score Based
    if (isFlashMode) {
        scoredVideos.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    } else {
        scoredVideos.sort((a, b) => b.meteorScore - a.meteorScore);
    }

    let gh = ""; let fh = "";

    scoredVideos.forEach(v => {
        const creator = channels?.find(c => String(c.id) === String(v.owner_id)) || {channel_name: "User", avatar_color: "#38bdf8"};
        const isLiked = likedVideos.includes(String(v.id));
        const isOwner = String(v.owner_id) === String(CURRENT_USER_ID);
        const isSubbed = subIds.includes(String(v.owner_id));
        
        const subBtnHtml = isOwner ? 
            `<button class="sub-btn disabled" disabled style="background:#1e293b; color:#94a3b8; cursor:not-allowed;">Owner</button>` :
            `<button onclick="toggleSubscription(event, '${v.owner_id}')" 
                class="sub-btn ${isSubbed ? 'subscribed' : ''}">
                ${isSubbed ? 'Subscribed' : 'Subscribe'}
            </button>`;

        if (v.is_flash && isFlashMode) {
            fh += `
            <div class="flash-slide" data-id="${v.id}">
                <div class="flash-video-wrapper">
                    <video class="flash-video" src="${v.video_url}" loop playsinline onplay="trackStart('${v.id}')" onpause="trackEnd('${v.id}', '${v.category}')" onclick="this.paused?this.play():this.pause()"></video>
                    <div class="flash-actions">
                        <div class="action-item" onclick="handleLike(this, '${v.id}')">
                            <i class="${isLiked ? 'fa-solid' : 'fa-regular'} fa-heart" style="color: ${isLiked ? '#ff4757' : 'white'};"></i>
                            <span>${v.likes_count || 0}</span>
                        </div>
                        <div class="action-item" onclick="openComments('${v.id}')">
                            <i class="fa-solid fa-comment"></i><span>${v.totalComms}</span>
                        </div>
                    </div>
                    <div class="flash-meta">
                        <div style="display:flex; align-items:center; gap:10px;"><b>@${creator.channel_name}</b> ${subBtnHtml}</div>
                        <p>${v.title}</p>
                    </div>
                </div>
            </div>`;
        } else if (!v.is_flash && !isFlashMode) {
            gh += `
            <div class="video-card">
                <div class="meteor-player-container">
                    <video src="${v.video_url}" onplay="trackStart('${v.id}')" onpause="trackEnd('${v.id}', '${v.category}')" onmouseover="this.play()" onmouseout="this.pause()" ontimeupdate="updateProgress(this, '${v.id}')"></video>
                    <div class="custom-progress-area" onclick="manualSeek(event, this)"><div class="watched-bar" id="bar-${v.id}"></div></div>
                </div>
                <div style="padding:15px;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                        <b style="color:white;">${v.title}</b>
                        <div style="display:flex; gap:10px; align-items:center;">
                             <button class="like-btn-minimal" onclick="handleLike(this, '${v.id}')">
                                <i class="${isLiked ? 'fa-solid' : 'fa-regular'} fa-heart" style="color: ${isLiked ? '#ff4757' : 'white'}"></i>
                             </button>
                             ${subBtnHtml}
                        </div>
                    </div>
                    <small style="color:#94a3b8;">${creator.channel_name}</small>
                </div>
            </div>`;
        }
    });

    const grid = document.getElementById('video-grid');
    const feed = document.getElementById('flash-player-feed');
    if (isFlashMode && feed) { feed.innerHTML = fh; setupFlashScroll(); } 
    else if (grid) { grid.innerHTML = gh; }
}

// 5. FIXED SWITCHER LOGIC
function showAccountSwitcher(e) {
    if(e) e.stopPropagation(); 
    document.getElementById('main-dropdown-view').style.display = 'none';
    document.getElementById('account-switcher-view').style.display = 'block';
    renderAccountList();
}

function hideAccountSwitcher(e) {
    if(e) e.stopPropagation();
    document.getElementById('main-dropdown-view').style.display = 'block';
    document.getElementById('account-switcher-view').style.display = 'none';
}

function toggleShortcutOptions(e) {
    if(e) e.stopPropagation();
    const opts = document.getElementById('shortcut-options');
    opts.style.display = opts.style.display === 'flex' ? 'none' : 'flex';
}

function renderAccountList() {
    const container = document.getElementById('account-list-container');
    const accounts = JSON.parse(localStorage.getItem('meteor_accounts') || "[]");
    const currentId = localStorage.getItem('meteor_forced_id');
    if(!container) return;
    
    container.innerHTML = "";
    accounts.forEach(acc => {
        const isCurrent = String(acc.id) === String(currentId);
        const row = document.createElement('div');
        row.className = "account-row" + (isCurrent ? " active-acc" : "");
        
        row.onclick = (e) => {
            e.stopPropagation();
            if(!isCurrent) fastSwitch(acc.id);
        };
        
        row.innerHTML = `
            <div class="acc-avatar" style="background: ${acc.color}">${acc.name[0]}</div>
            <div class="acc-details">
                <span class="acc-name">${acc.name} ${isCurrent ? '<i class="fa-solid fa-circle-check check-icon"></i>' : ''}</span>
                <span class="acc-meta">${isCurrent ? 'Current channel' : 'Signed in'}</span>
            </div>
            ${!isCurrent ? `<i class="fa-solid fa-trash-can delete-shortcut" onclick="removeAccountShortcut(event, '${acc.id}')"></i>` : ''}
        `;
        container.appendChild(row);
    });
}

// 6. IDENTITY & AUTHENTICATION
async function setupUserIdentity() {
    const { data } = await meteorSupabase.from('channels').select('*').eq('id', CURRENT_USER_ID).single();
    if (data) {
        const letter = document.getElementById('nav-user-letter');
        const d_name = document.getElementById('dropdown-user-name');
        const d_avatar = document.getElementById('current-avatar-small');

        if(letter) { letter.innerText = data.channel_name[0]; letter.style.background = data.avatar_color; }
        if(d_name) d_name.innerText = data.channel_name;
        if(d_avatar) { d_avatar.innerText = data.channel_name[0]; d_avatar.style.background = data.avatar_color; }
        
        saveAccountShortcut(data.id, data.channel_name, data.avatar_color);
    }
}

async function loginUser(e) {
    if(e) e.preventDefault();
    const n = document.getElementById('login-name').value;
    const { data } = await meteorSupabase.from('channels').select('*').eq('channel_name', n).single();
    if (data) { 
        saveAccountShortcut(data.id, data.channel_name, data.avatar_color);
        localStorage.setItem('meteor_logged_in', 'true'); 
        localStorage.setItem('meteor_forced_id', data.id); 
        location.reload(); 
    }
}

async function registerUser(e) {
    if(e) e.preventDefault();
    const n = document.getElementById('reg-name').value;
    const p = document.getElementById('reg-password').value;
    const chosenColor = document.getElementById('reg-color-picker')?.value || '#38bdf8';
    
    const { data } = await meteorSupabase.from('channels').insert({ 
        channel_name: n, 
        manual_password: p, 
        avatar_color: chosenColor 
    }).select().single();
    
    if(data) {
        saveAccountShortcut(data.id, data.channel_name, data.avatar_color);
        localStorage.setItem('meteor_logged_in', 'true'); 
        localStorage.setItem('meteor_forced_id', data.id); 
        location.reload();
    }
}

function saveAccountShortcut(id, name, color) {
    let accounts = JSON.parse(localStorage.getItem('meteor_accounts') || "[]");
    if (!accounts.find(acc => String(acc.id) === String(id))) {
        accounts.push({ id, name, color });
        localStorage.setItem('meteor_accounts', JSON.stringify(accounts));
    }
}

function fastSwitch(id) {
    localStorage.setItem('meteor_forced_id', id);
    localStorage.setItem('meteor_logged_in', 'true');
    location.reload();
}

function removeAccountShortcut(e, id) {
    if(e) e.stopPropagation();
    let accounts = JSON.parse(localStorage.getItem('meteor_accounts') || "[]");
    accounts = accounts.filter(a => String(a.id) !== String(id));
    localStorage.setItem('meteor_accounts', JSON.stringify(accounts));
    renderAccountList();
}

// 7. LIVE ANALYTICS
async function updateSubscriberCount() {
    if (!CURRENT_USER_ID) return;
    const { count, error } = await meteorSupabase.from('subscriptions')
        .select('*', { count: 'exact', head: true })
        .eq('creator_id', CURRENT_USER_ID);
    if (!error) {
        const display = document.getElementById('sub-count-display');
        if (display) display.innerText = count || 0;
    }
}

function initRealtimeSubs() {
    if (!CURRENT_USER_ID) return;
    meteorSupabase.channel('live-analytics').on('postgres_changes', 
        { event: '*', schema: 'public', table: 'subscriptions' }, 
        (payload) => {
            if (payload.new?.creator_id === CURRENT_USER_ID || payload.old?.creator_id === CURRENT_USER_ID) {
                updateSubscriberCount();
            }
        }
    ).subscribe();
}

// 8. UTILITIES & PLAYER LOGIC
function updateProgress(video, vidId) {
    const bar = document.getElementById(`bar-${vidId}`);
    if (bar) bar.style.width = (video.currentTime / video.duration) * 100 + "%";
}

function manualSeek(e, progressArea) {
    const video = progressArea.closest('.meteor-player-container').querySelector('video');
    const rect = progressArea.getBoundingClientRect();
    video.currentTime = ((e.pageX - rect.left) / rect.width) * video.duration;
}

function trackStart(id) { 
    watchStartTime = Date.now(); 
    meteorSupabase.rpc('increment_views', { vid_id: id }); 
}

// ALGORITHM: Track rejection based on duration
function trackEnd(id, category) {
    const watchDuration = Date.now() - watchStartTime;
    
    // SUCCESS: 5 seconds+
    if (watchDuration > 5000 && !seenVideos.includes(id)) {
        seenVideos.push(id);
        localStorage.setItem('meteor_seen_history', JSON.stringify(seenVideos));
    }
    // REJECTION: Less than 2 seconds swipe
    else if (watchDuration < 2000 && category) {
        if (!rejectedInterests.includes(category)) {
            rejectedInterests.push(category);
            localStorage.setItem('meteor_rejected_interests', JSON.stringify(rejectedInterests));
        }
    }
}

function setupFlashScroll() {
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(e => { if (e.isIntersecting) e.target.play(); else e.target.pause(); });
    }, { threshold: 0.8 });
    document.querySelectorAll('.flash-video').forEach(v => observer.observe(v));
}

async function toggleSubscription(e, creatorId) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if (!CURRENT_USER_ID) return alert("Please login to subscribe!");
    const btn = e.currentTarget;
    const isSubbed = btn.classList.contains('subscribed');

    if (!isSubbed) {
        btn.innerText = "Subscribed"; btn.classList.add('subscribed');
        await meteorSupabase.from('subscriptions').insert({ follower_id: CURRENT_USER_ID, creator_id: String(creatorId) });
    } else {
        btn.innerText = "Subscribe"; btn.classList.remove('subscribed');
        await meteorSupabase.from('subscriptions').delete().eq('follower_id', CURRENT_USER_ID).eq('creator_id', String(creatorId));
    }
}

// 9. COMMENTS ENGINE
function setupCommentDrawer() {}
async function openComments(vidId) {
    activeVideoId = vidId;
    const drawer = document.getElementById('comment-drawer');
    drawer.classList.add('active');
    loadComments();
}

async function loadComments() {
    const list = document.getElementById('comment-list');
    list.innerHTML = "Loading...";
    const { data } = await meteorSupabase.from('comments').select('*').eq('video_id', activeVideoId).order('created_at', {ascending: false});
    
    list.innerHTML = data?.length ? "" : "No comments yet.";
    data?.forEach(c => {
        list.innerHTML += `<div style="margin-bottom:15px; color:white;"><b style="color:var(--accent);">User</b><p style="margin:5px 0;">${c.text}</p></div>`;
    });
}

async function postComment() {
    const input = document.getElementById('new-comment-text');
    if (!input.value || !activeVideoId) return;
    await meteorSupabase.from('comments').insert({ video_id: activeVideoId, text: input.value, user_id: CURRENT_USER_ID });
    input.value = "";
    loadComments();
}

// 10. UPLOAD SYSTEM
function toggleUploadModal() {
    const up = document.getElementById('upload-overlay');
    if(up) up.style.display = (up.style.display === 'flex') ? 'none' : 'flex';
}

async function handleUpload(e) {
    if(e) e.preventDefault();
    const title = document.getElementById('upload-title').value;
    const url = document.getElementById('upload-video-url').value;
    const cat = document.getElementById('upload-category').value;

    const { error } = await meteorSupabase.from('videos').insert({
        title: title, video_url: url, is_flash: (cat === 'flash'), owner_id: CURRENT_USER_ID, category: cat
    });

    if (!error) { toggleUploadModal(); location.reload(); }
    else { alert("Upload error: " + error.message); }
}

async function handleLike(el, vidId) {
    const vidIdStr = String(vidId);
    const icon = el.querySelector('i');
    
    if(likedVideos.includes(vidIdStr)) {
        likedVideos = likedVideos.filter(id => id !== vidIdStr);
        icon.className = "fa-regular fa-heart";
        icon.style.color = "white";
    } else {
        likedVideos.push(vidIdStr);
        icon.className = "fa-solid fa-heart";
        icon.style.color = "#ff4757";
        await meteorSupabase.rpc('increment_likes', { vid_id: vidId });
    }
    localStorage.setItem('meteor_liked_videos', JSON.stringify(likedVideos));
}

function logoutUser() { localStorage.clear(); location.reload(); }

/**
 * METEOR OVER-CAPACITY / END OF FEED HANDLER
 * Shows the "No New Shorts" screen when the algorithm filters out all content
 */

function showEndOfFeed() {
    const feed = document.getElementById('flash-player-feed');
    if (!feed) return;

    // Create the "Sad State" slide
    const endSlide = document.createElement('div');
    endSlide.className = "flash-slide";
    endSlide.style.display = "flex";
    endSlide.style.justifyContent = "center";
    endSlide.style.alignItems = "center";
    endSlide.style.background = "linear-gradient(to bottom, #0f172a, #020617)";
    
    endSlide.innerHTML = `
        <div style="text-align: center; padding: 20px;">
            <i class="fa-solid fa-face-frown" style="font-size: 80px; color: #38bdf8; margin-bottom: 20px; opacity: 0.8;"></i>
            <h2 style="color: white; font-size: 24px; margin-bottom: 10px;">No new shorts for you today</h2>
            <p style="color: #94a3b8; font-size: 14px; max-width: 250px; margin: 0 auto 25px;">
                You've seen everything or hidden interests you didn't like. Check back later for fresh content!
            </p>
            <button onclick="resetInterestsAndReload()" 
                style="background: #38bdf8; color: #0f172a; border: none; padding: 12px 24px; border-radius: 50px; font-weight: 800; cursor: pointer; transition: transform 0.2s;">
                RESET INTERESTS
            </button>
        </div>
    `;

    feed.innerHTML = ""; // Clear the feed
    feed.appendChild(endSlide);
}

// Helper to let the user clear their "Rejections" so they can see videos again
function resetInterestsAndReload() {
    localStorage.removeItem('meteor_rejected_interests');
    localStorage.removeItem('meteor_seen_history'); // Optional: clears watch history too
    location.reload();
}

/**
 * INTEGRATION FIX: 
 * Update the loadVideos function to trigger showEndOfFeed() 
 * if scoredVideos.length === 0
 */
const originalLoadVideos = loadVideos;
loadVideos = async function(isFlashMode) {
    await originalLoadVideos(isFlashMode);
    
    // Check if we are in Flash mode and if the feed is empty after filtering
    if (isFlashMode) {
        const feed = document.getElementById('flash-player-feed');
        if (feed && feed.children.length === 0) {
            showEndOfFeed();
        }
    }
};