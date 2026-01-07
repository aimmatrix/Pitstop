const API_PREFIX = '/M01043882';
let currentUser = null;

document.addEventListener('DOMContentLoaded', () => {
    checkLoginStatus();
    setupEventListeners();
    loadTeamRadio();
    setInterval(loadTeamRadio, 30000); // Auto-update every 30s
});

// This switches between different views (Login, Register, App) by hiding others
function showView(viewId) {
    document.querySelectorAll('.view').forEach(el => el.classList.add('hidden'));
    document.getElementById(viewId).classList.remove('hidden');
}

// This sets up all the button clicks and form submissions
function setupEventListeners() {
    // Auth Switchers
    document.getElementById('link-to-register').addEventListener('click', (e) => {
        e.preventDefault();
        showView('view-register');
    });

    document.getElementById('link-to-login').addEventListener('click', (e) => {
        e.preventDefault();
        showView('view-login');
    });

    // These are the Forms
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('register-form').addEventListener('submit', handleRegister);
    document.getElementById('post-form').addEventListener('submit', handlePost);

    // Sidebar
    document.querySelectorAll('.nav-link').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
            e.target.classList.add('active');
            
            const target = e.target.dataset.target;
            handleNavigation(target);
        });
    });

    document.getElementById('logout-btn').addEventListener('click', handleLogout);

    // Search Inputs
    const userSearchInput = document.getElementById('user-search-input');
    if (userSearchInput) {
        userSearchInput.addEventListener('input', debounce((e) => {
            searchUsers(e.target.value);
        }, 300));
    }
    
    const contentSearchInput = document.getElementById('content-search-input');
    if (contentSearchInput) {
        contentSearchInput.addEventListener('input', debounce((e) => {
            searchContent(e.target.value);
        }, 300));
    }

    // Profile Upload
    const profileUploadInput = document.getElementById('profile-upload-input');
    if (profileUploadInput) {
        profileUploadInput.addEventListener('change', handleProfileUpload);
    }
}

// This handles switching content sections within the pitsop (Feed, Search, Profile)
function handleNavigation(target) {
    // Hide all content sections
    document.querySelectorAll('.content-section').forEach(el => el.classList.add('hidden'));

    if (target === 'feed') {
        document.getElementById('feed-section').classList.remove('hidden');
        loadMainFeed();
    } else if (target === 'search') {
        document.getElementById('search-section').classList.remove('hidden');
    } else if (target === 'profile') {
        document.getElementById('profile-section').classList.remove('hidden');
        loadProfile();
    }
}

// this is the authentication

// This checks if the user is already logged in when the page loads
async function checkLoginStatus() {
    try {
        const res = await fetch(`${API_PREFIX}/login`);
        const data = await res.json();
        
        if (data.loggedIn) {
            currentUser = data;
            updateUserInfoDisplay();
            showView('view-app');
            loadMainFeed();
        } else {
            showView('view-login');
        }
    } catch (err) {
        console.error('Auth check failed', err);
        showView('view-login');
    }
}

// This handles user registration with password validation
async function handleRegister(e) {
    e.preventDefault();
    const username = document.getElementById('register-username').value;
    const email = document.getElementById('register-email').value;
    const password = document.getElementById('register-password').value;

    // Regex: Minimum 8 chars, at least one letter and one number
    const passwordRegex = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{8,}$/;

    if (!passwordRegex.test(password)) {
        alert('Password must be at least 8 characters long and contain both letters and numbers.');
        return;
    }

    try {
        // Backend expects POST /users for registration
        const res = await fetch(`${API_PREFIX}/users`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, email, password })
        });

        if (res.ok) {
            alert('Registration successful! Please login.');
            showView('view-login');
        } else {
            const data = await res.json();
            alert(data.error || 'Registration failed');
        }
    } catch (err) {
        console.error(err);
        alert('An error occurred during registration');
    }
}

// This handles logging the user in
async function handleLogin(e) {
    e.preventDefault();
    const username = document.getElementById('login-username').value;
    const password = document.getElementById('login-password').value;

    try {
        const res = await fetch(`${API_PREFIX}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });

        if (res.ok) {
            checkLoginStatus();
        } else {
            const data = await res.json();
            alert(data.error || 'Login failed');
        }
    } catch (err) {
        console.error(err);
        alert('Login error');
    }
}

// This logs the user out and reloads the page
async function handleLogout(e) {
    e.preventDefault();
    
    try {
        // Backend exposes DELETE /login for logout
        const res = await fetch(`${API_PREFIX}/login`, { method: 'DELETE' });
        
        if (res.ok) {
            currentUser = null;
            window.location.reload(); 
        } else {
            console.error('Logout failed');
            // Fallback reload
            window.location.reload();
        }
    } catch (err) {
        console.error('Logout error', err);
        window.location.reload();
    }
}

// This updates the sidebar with the logged-in user's name
function updateUserInfoDisplay() {
    const display = document.getElementById('user-info-display');
    if (display && currentUser) {
        display.innerHTML = `
            <div style="margin-top: auto; padding-top: 1rem; border-top: 1px solid #eee;">
                <small>Logged in as:</small><br>
                <strong>${currentUser.username}</strong>
            </div>
        `;
    }
}

/* --- FEED --- */

// This fetches and displays posts for the main feed
async function loadMainFeed() {
    const feedContainer = document.getElementById('the-track-feed');
    feedContainer.innerHTML = '<p style="text-align:center;">Loading telemetry...</p>';

    try {
        // 1. Try to fetch followed users' posts
        // Add timestamp and cache headers to prevent caching
        let res = await fetch(`${API_PREFIX}/feed?t=${Date.now()}`, {
            cache: 'no-store',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache'
            }
        });
        let posts = await res.json();
        let isRecent = false;

        // 2. If empty, fetch recent posts from all users
        if (posts.length === 0) {
            res = await fetch(`${API_PREFIX}/contents?t=${Date.now()}`, {
                cache: 'no-store',
                headers: {
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    'Pragma': 'no-cache'
                }
            });
            posts = await res.json();
            isRecent = true;
        }

        renderPosts(posts, isRecent);

    } catch (err) {
        console.error('Error loading feed', err);
        feedContainer.innerHTML = '<p style="color:red; text-align:center;">Error loading data from the pit wall.</p>';
    }
}

// This creates the HTML for each post in the feed
function renderPosts(posts, isRecent) {
    const feedContainer = document.getElementById('the-track-feed');
    feedContainer.innerHTML = '';

    if (isRecent) {
        const header = document.createElement('h3');
        header.textContent = 'Pit Lane: Recent Activity';
        header.style.marginBottom = '1rem';
        header.style.color = 'var(--ferrari-red)';
        feedContainer.appendChild(header);
    }

    if (posts.length === 0) {
        feedContainer.innerHTML += '<p>No activity on the track yet.</p>';
        return;
    }

    posts.forEach(post => {
        const card = document.createElement('div');
        card.className = 'post-card';

        const date = new Date(post.timestamp).toLocaleString();
        
                let imageHtml = '';
        if (post.image) {
            // Handle both data URLs (base64) and file paths
            let imageSrc;
            if (post.image.startsWith('data:')) {
                // Data URL - use directly without modification
                imageSrc = post.image;
            } else if (post.image.startsWith('/')) {
                // File path - prepend API prefix
                imageSrc = `${API_PREFIX}${post.image}`;
            } else {
                // Skip invalid image data
                imageSrc = null;
            }
            
            if (imageSrc) {
                imageHtml = `<img src="${imageSrc}" alt="Post Image" class="post-image">`;
            }
        
        }

        card.innerHTML = `
            <div class="post-header">
                <span class="author-name">@${post.authorName || 'Unknown Driver'}</span>
                <span class="post-date">${date}</span>
            </div>
            <div class="post-content">
                <p>${escapeHtml(post.text)}</p>
                ${imageHtml}
            </div>
        `;

        feedContainer.appendChild(card);
    });
}

/* --- POSTING --- */

// This handles creating a new post with text and optional image
async function handlePost(e) {
    e.preventDefault();
    const text = document.getElementById('post-text').value;
    const fileInput = document.getElementById('post-image');
    
    if (!text && (!fileInput.files || fileInput.files.length === 0)) {
        alert('Please enter text or select an image');
        return;
    }

    // Convert image to base64 if provided, otherwise send as JSON
    let imageUrl = null;
    if (fileInput.files[0]) {
        // For file uploads, convert to base64 data URL
        const reader = new FileReader();
        reader.onload = async function() {
            imageUrl = reader.result; // This will be a data URL (base64)
            await sendPost(text, imageUrl);
        };
        reader.readAsDataURL(fileInput.files[0]);
        return; // Wait for file to be read
    } else {
        await sendPost(text, null);
    }
}

async function sendPost(text, imageUrl) {
    try {
        const body = { text };
        if (imageUrl) {
            body.imageUrl = imageUrl;
        }

        const res = await fetch(`${API_PREFIX}/contents`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });

        if (res.ok) {
            // Clear form
            document.getElementById('post-text').value = '';
            const fileInput = document.getElementById('post-image');
            if (fileInput) fileInput.value = '';
            // Reload feed
            loadMainFeed();
        } else {
            // Check if response is JSON
            const contentType = res.headers.get('content-type');
            if (contentType && contentType.includes('application/json')) {
                const data = await res.json();
                alert(data.error || data.message || 'Failed to post');
            } else {
                const text = await res.text();
                console.error('Non-JSON response:', text);
                alert('Error creating post');
            }
        }
    } catch (err) {
        console.error(err);
        alert('Error creating post');
    }
}

/* --- SOCIAL / SEARCH --- */

// This searches for posts (content)
async function searchContent(query) {
    const resultsContainer = document.getElementById('content-search-results');
    if (!query) {
        resultsContainer.innerHTML = '';
        return;
    }

    try {
        const res = await fetch(`${API_PREFIX}/contents?q=${encodeURIComponent(query)}`);
        const posts = await res.json();

        resultsContainer.innerHTML = '';
        if (posts.length === 0) {
            resultsContainer.innerHTML = '<p style="color: #666; padding: 10px;">No posts found matching your query.</p>';
            return;
        }

        posts.forEach(post => {
            const card = document.createElement('div');
            card.className = 'post-card';
            card.style.border = '1px solid #eee';
            card.style.padding = '10px';
            card.style.marginBottom = '10px';
            card.style.background = 'var(--feed-bg)'; // Match main feed style
            card.style.color = 'var(--white)'; // Match main feed style

            const date = new Date(post.timestamp).toLocaleDateString();
            
            card.innerHTML = `
                <div class="post-header" style="margin-bottom:5px;">
                    <strong>@${post.authorName}</strong> <small style="color:#666;">${date}</small>
                </div>
                <div class="post-content">
                    <p>${escapeHtml(post.text)}</p>
                </div>
            `;
            resultsContainer.appendChild(card);
        });

    } catch (err) {
        console.error('Content search error', err);
    }
}

// This searches for users and displays follow/unfollow buttons
async function searchUsers(query) {
    const resultsContainer = document.getElementById('user-search-results');
    if (!query) {
        resultsContainer.innerHTML = '';
        return;
    }

    try {
        const res = await fetch(`${API_PREFIX}/users?q=${encodeURIComponent(query)}`);
        const users = await res.json();

        resultsContainer.innerHTML = '';
        if (users.length === 0) {
            resultsContainer.innerHTML = '<p style="color: #666; padding: 10px;">No drivers found matching your query.</p>';
            return;
        }

        users.forEach(user => {
            // Don't show self
            if (currentUser && user._id === currentUser.userId) return;

            const div = document.createElement('div');
            div.className = 'user-result-item';
            
            const isFollowing = user.isFollowing;
            const btnText = isFollowing ? 'Following' : 'Follow';
            // Removed disabled logic to allow clicking to unfollow
            
            div.innerHTML = `
                <span>${escapeHtml(user.username)}</span>
                <button class="btn-follow btn-primary" 
                    style="padding: 5px 10px; font-size: 0.8rem; ${isFollowing ? 'background-color: #ccc;' : ''}" 
                    data-id="${user._id}"
                    data-following="${isFollowing}"
                >
                    ${btnText}
                </button>
            `;
            resultsContainer.appendChild(div);
        });

        // Add event listeners to new buttons
        document.querySelectorAll('.btn-follow').forEach(btn => {
            btn.addEventListener('click', (e) => toggleFollow(e.target));
        });

    } catch (err) {
        console.error('Search error', err);
    }
}

// This toggles between following and unfollowing a user
async function toggleFollow(btnElement) {
    const targetId = btnElement.getAttribute('data-id');
    if (!targetId) {
        console.error('No target ID found');
        return;
    }
    
    // Read current state from DOM
    const isFollowing = btnElement.getAttribute('data-following') === 'true';
    
    console.log(`[toggleFollow] Target: ${targetId}, Currently following: ${isFollowing}`);

    let url, options;
    
    if (isFollowing) {
        // UNFOLLOW: DELETE request with targetUserId in query string
        url = `${API_PREFIX}/follow?targetUserId=${encodeURIComponent(targetId)}`;
        options = {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            }
        };
        console.log(`[toggleFollow] Sending DELETE to: ${url}`);
    } else {
        // FOLLOW: POST request with targetUserId in body
        url = `${API_PREFIX}/follow`;
        options = {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ targetUserId: targetId })
        };
        console.log(`[toggleFollow] Sending POST to: ${url} with body:`, { targetUserId: targetId });
    }

    try {
        const res = await fetch(url, options);
        const responseData = await res.json();
        
        console.log(`[toggleFollow] Response status: ${res.status}`, responseData);

        if (res.ok) {
            // Success: Update UI
            const newState = !isFollowing;
            btnElement.setAttribute('data-following', String(newState));
            btnElement.textContent = newState ? 'Following' : 'Follow';
            btnElement.style.backgroundColor = newState ? '#ccc' : '';
            console.log(`[toggleFollow] UI updated. New state: ${newState}`);
        } else {
            // Error from server
            alert(responseData.message || responseData.error || 'Action failed');
            console.error('[toggleFollow] Server error:', responseData);
        }
    } catch (err) {
        console.error('[toggleFollow] Network/parse error:', err);
        alert('Error updating follow status: ' + err.message);
    }
}

// This loads user profile data including followers/following counts
async function loadProfile() {
    try {
        // Add cache busting
        const res = await fetch(`${API_PREFIX}/profile?t=${Date.now()}`);
        const user = await res.json();

        document.getElementById('profile-username').textContent = user.username;
        document.getElementById('profile-email').textContent = user.email || 'N/A';
        
        // Update counts
        document.getElementById('profile-following-count').textContent = user.followingCount || 0;
        document.getElementById('profile-followers-count').textContent = user.followersCount || 0;

        // Update Avatar
        const imgEl = document.getElementById('profile-image');
        const placeholderEl = document.getElementById('profile-placeholder');

        if (user.profilePic) {
            // Ensure path is correct relative to public base URL
            const fullPath = user.profilePic.startsWith('/') ? `${API_PREFIX}${user.profilePic}` : `${API_PREFIX}/${user.profilePic}`;
            imgEl.src = fullPath; // Path from DB
            imgEl.classList.remove('hidden');
            placeholderEl.classList.add('hidden');
        } else {
            imgEl.src = '';
            imgEl.classList.add('hidden');
            placeholderEl.classList.remove('hidden');
        }

    } catch (err) {
        console.error('Profile load error', err);
    }
}

// This handles uploading a new profile picture
async function handleProfileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('avatar', file);

    try {
        const res = await fetch(`${API_PREFIX}/profile/upload`, {
            method: 'POST',
            body: formData
        });

        if (res.ok) {
            // Reload profile to show new image
            loadProfile();
        } else {
            const data = await res.json();
            alert(data.error || 'Failed to upload profile picture');
        }
    } catch (err) {
        console.error(err);
        alert('Error uploading profile picture');
    }
}

/* --- UTILS --- */

// This gets the live team radio messages using the AJAX and the openF1 API
async function loadTeamRadio() {
    const radioList = document.getElementById('team-radio-list');
    if (!radioList) return;

    try {
        const res = await fetch(`${API_PREFIX}/team-radio`);

        // Check status first
        if (!res.ok) {
            // Try to get error message from response
            try {
                const errorData = await res.json();
                if (errorData && errorData.error) {
                    radioList.innerHTML = `<p style="font-size: 0.9rem; color: #666;">${errorData.error}</p>`;
                    return;
                }
            } catch (e) {
                // If JSON parsing fails, just show generic message
            }
            radioList.innerHTML = '<p style="font-size: 0.9rem; color: #666;">Radio unavailable</p>';
            return;
        }

        // Response is OK, parse JSON
        let messages = [];
        try {
            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
                messages = await res.json();
            } else {
                const text = await res.text();
                console.error('Team radio non-JSON response:', text);
                radioList.innerHTML = '<p style="font-size: 0.9rem; color: #666;">Radio unavailable</p>';
                return;
            }
        } catch (parseErr) {
            console.error('Team radio JSON parse error:', parseErr);
            radioList.innerHTML = '<p style="font-size: 0.9rem; color: #666;">Radio unavailable</p>';
            return;
        }

        // Check if response is an error object
        if (messages && messages.error) {
            radioList.innerHTML = `<p style="font-size: 0.9rem; color: #666;">${messages.error}</p>`;
            return;
        }
        
        if (!Array.isArray(messages)) {
            console.warn('Team radio response was not an array, resetting to empty array');
            messages = [];
        }
        
        radioList.innerHTML = '';
        if (messages.length === 0) {
            radioList.innerHTML = '<p style="font-size: 0.9rem; color: #666;">Radio unavailable</p>';
            return;
        }

        messages.forEach(msg => {
            const div = document.createElement('div');
            div.className = 'radio-item';
            
            const date = new Date(msg.date).toLocaleTimeString();
            const driver = msg.driver_number ? `Car #${msg.driver_number}` : 'Pit Wall';

            div.innerHTML = `
                <div class="radio-header">
                    <span class="driver-number">${driver}</span>
                    <span>${date}</span>
                </div>
                <audio controls class="radio-audio" src="${msg.recording_url}"></audio>
            `;
            radioList.appendChild(div);
        });
    } catch (err) {
        console.error('Radio error', err);
        radioList.innerHTML = '<p style="font-size: 0.9rem; color: #666;">Radio unavailable</p>';
    }
}

// This delays a function call so it doesn't run too many times (used for search)
function debounce(func, wait) {
    let timeout;
    return function(...args) {
        const context = this;
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(context, args), wait);
    };
}

// This cleans text to prevent XSS attacks
function escapeHtml(text) {
    if (!text) return '';
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
