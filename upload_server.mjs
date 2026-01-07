import express from 'express';
import { MongoClient, ObjectId } from 'mongodb';
import session from 'express-session';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

// This sets up the file paths so the server knows where it is running
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = 8080;
const STUDENT_ID = 'M01043882';

// --- Security Headers (including Content Security Policy) ---
// This CSP allows this app to load its own resources, Google Fonts, and
// connect back to itself while blocking everything else by default.
app.use((req, res, next) => {
    res.setHeader(
        'Content-Security-Policy',
        [
            "default-src 'self'",
            "script-src 'self'",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' https://fonts.gstatic.com",
            "img-src 'self' data:",
            // Allow audio from OpenF1 and the official F1 livetiming domain
            "media-src 'self' https://api.openf1.org https://livetiming.formula1.com",
            "connect-src 'self'",
            "frame-ancestors 'self'",
            "base-uri 'self'",
            "form-action 'self'"
        ].join('; ')
    );
    next();
});

// Database Configuration
const mongoUrl = 'mongodb://127.0.0.1:27017'; // Changed to IPv4
const dbName = 'pitstop_db';
let db;

// Robust DB connection function with retry
async function connectDB() {
    let attempts = 5;
    while (attempts > 0) {
        try {
            const client = new MongoClient(mongoUrl);
            await client.connect();
            db = client.db(dbName);
            console.log('Connected to MongoDB');
            return; // Success
        } catch (err) {
            console.error(`MongoDB Connection Failed (Attempts left: ${attempts}):`, err.message);
            attempts--;
            await new Promise(r => setTimeout(r, 2000)); // Wait 2s
        }
    }
    console.error('CRITICAL: Could not connect to MongoDB. Exiting.');
    process.exit(1);
}

// Start connection immediately
connectDB();

app.use(express.json({ limit: '10mb' })); // Increased limit for base64 images
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Middleware: Block requests until DB is ready
app.use((req, res, next) => {
    if (!db) {
        return res.status(503).json({ error: 'Service Unavailable: Database connecting...' });
    }
    next();
});

// This configures the middleware to handle JSON data, form data, and serve static files from the 'public' folder
// Disable caching for development to ensure latest files are always served
app.use(`/${STUDENT_ID}`, express.static(path.join(__dirname, 'public'), {
    etag: false,
    lastModified: false,
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
}));

// Explicit root handlers to ensure index.html loads whether or not there is a trailing slash
app.get(`/${STUDENT_ID}`, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.get(`/${STUDENT_ID}/`, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Endpoint used by Chrome DevTools; we return an empty JSON object so it
// no longer 404s under our CSP.
app.get('/.well-known/appspecific/com.chrome.devtools.json', (req, res) => {
    res.type('application/json').send('{}');
});



// This sets up user sessions so they stay logged in
app.use(session({
    secret: 'pitstop_secret_key',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false } // Set to true if using HTTPS
}));

// This checks if the 'uploads' folder exists and creates it if it doesn't
const uploadDir = path.join(__dirname, 'public/uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

// This configures Multer to save uploaded files with a timestamp to avoid name conflicts
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        cb(null, Date.now() + '-' + file.originalname);
    }
});
const upload = multer({ storage: storage });

// This middleware checks if a user is logged in before allowing access to protected routes
function isAuthenticated(req, res, next) {
    if (req.session.userId) {
        return next();
    }
    res.status(401).json({ error: 'Unauthorized' });
}

// Routes

// This registers a new user by saving their details to the database
app.post(`/${STUDENT_ID}/users`, async (req, res) => {
    try {
        const { username, password, email } = req.body;
        if (!username || !password) {
            return res.status(400).json({ error: 'Username and password are required' });
        }

        const users = db.collection('users');
        const existingUser = await users.findOne({ username });
        
        if (existingUser) {
            return res.status(409).json({ error: 'User already exists' });
        }

        const result = await users.insertOne({ username, password, email });
        res.status(201).json({ message: 'User registered', userId: result.insertedId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// This logs a user in by checking their credentials and creating a session
app.post(`/${STUDENT_ID}/login`, async (req, res) => {
    try {
        const { username, password } = req.body;
        const users = db.collection('users');
        const user = await users.findOne({ username, password }); // Note: Use hashing in production

        if (user) {
            req.session.userId = user._id;
            req.session.username = user.username;
            res.json({ message: 'Login successful' });
        } else {
            res.status(401).json({ error: 'Invalid credentials' });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// This checks if the user is currently logged in
app.get(`/${STUDENT_ID}/login`, (req, res) => {
    if (req.session.userId) {
        res.json({ loggedIn: true, username: req.session.username, userId: req.session.userId });
    } else {
        res.json({ loggedIn: false });
    }
});

// This logs the user out by destroying their session
app.delete(`/${STUDENT_ID}/login`, (req, res) => {
    req.session.destroy(err => {
        if (err) {
            return res.status(500).json({ error: 'Could not log out' });
        }
        res.json({ message: 'Logout successful' });
    });
});

// This fetches live F1 team radio messages from an external API
app.get(`/${STUDENT_ID}/team-radio`, async (req, res) => {
    try {
        console.log('[TEAM RADIO] Incoming request');

        // Fetch team radio directly from the API
        const radioUrl = 'https://api.openf1.org/v1/team_radio';
        console.log('[TEAM RADIO] Fetching from:', radioUrl);
        
        const radioRes = await fetch(radioUrl);
        
        if (!radioRes.ok) {
            console.log('[TEAM RADIO] API request failed with status:', radioRes.status);
            return res.status(503).json({ error: 'Radio unavailable' });
        }

        const radioData = await radioRes.json();
        
        if (!Array.isArray(radioData) || radioData.length === 0) {
            console.log('[TEAM RADIO] No radio data returned');
            return res.status(503).json({ error: 'Radio unavailable' });
        }

        // Filter and sort by date (most recent first)
        const latestRadio = radioData
            .filter(item => item && item.date && item.recording_url)
            .sort((a, b) => new Date(b.date) - new Date(a.date));

        if (latestRadio.length === 0) {
            console.log('[TEAM RADIO] No valid radio data after filtering');
            return res.status(503).json({ error: 'Radio unavailable' });
        }

        // Return the 3 most recent radio messages
        const recentRadio = latestRadio.slice(0, 3);
        console.log(`[TEAM RADIO] Returning ${recentRadio.length} radio messages`);
        res.json(recentRadio);

    } catch (err) {
        console.error('[TEAM RADIO] Error:', err);
        return res.status(503).json({ error: 'Radio unavailable' });
    }
});

// This saves a new post with text and image (optional)
// Handle JSON requests for creating posts
app.post(`/${STUDENT_ID}/contents`, isAuthenticated, async (req, res) => {
    try {
        const { text, imageUrl } = req.body;
        
        if (!text) {
            return res.status(400).json({ error: 'Text is required' });
        }

        const post = {
            text,
            image: imageUrl || null, // Accept imageUrl from JSON, or null
            timestamp: new Date(),
            authorId: new ObjectId(req.session.userId),
            authorName: req.session.username
        };

        const posts = db.collection('posts');
        await posts.insertOne(post);
        console.log("Post created successfully by:", req.session.username);
        res.status(201).json({ message: 'Post created', post });
    } catch (err) {
        console.error("Error in /contents POST:", err);
        res.status(500).json({ error: err.message });
    }
});

// Handle form-data requests with file uploads (optional alternative)
app.post(`/${STUDENT_ID}/contents/upload`, isAuthenticated, upload.single('image'), async (req, res) => {
    try {
        const { text } = req.body;
        const imagePath = req.file ? `/uploads/${req.file.filename}` : null;

        const post = {
            text,
            image: imagePath,
            timestamp: new Date(),
            authorId: new ObjectId(req.session.userId),
            authorName: req.session.username
        };

        const posts = db.collection('posts');
        await posts.insertOne(post);
        console.log("Post created successfully by:", req.session.username);
        res.status(201).json({ message: 'Post created', post });
    } catch (err) {
        console.error("Error in /contents POST:", err);
        res.status(500).json({ error: err.message });
    }
});

// This gets data for the feed, showing posts from users the current user follows
app.get(`/${STUDENT_ID}/feed`, isAuthenticated, async (req, res) => {
    try {
        // Prevent browser caching - always fetch fresh data
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        
        const follows = db.collection('follows');
        const currentUserId = new ObjectId(req.session.userId);

        // Find users the current user follows
        const userFollows = await follows.find({ followerId: currentUserId }).toArray();

        if (userFollows.length === 0) {
            return res.json([]);
        }

        const followingIds = userFollows.map(f => f.followingId);
        // followingIds.push(currentUserId); // Removed: Feed only shows followed users

        const posts = db.collection('posts');
        const feedPosts = await posts.find({ authorId: { $in: followingIds } })
            .sort({ timestamp: -1 })
            .toArray();

        res.json(feedPosts);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// This searches for posts or returns the most recent ones if no query is provided
app.get(`/${STUDENT_ID}/contents`, async (req, res) => {
    try {
        // Prevent browser caching - always fetch fresh data
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        
        const query = req.query.q;
        const posts = db.collection('posts');

        if (query) {
            const matchingPosts = await posts.find({ 
                text: { $regex: query, $options: 'i' } 
            }).toArray();
            res.json(matchingPosts);
        } else {
            const recentPosts = await posts.find()
                .sort({ timestamp: -1 })
                .limit(5)
                .toArray();
            res.json(recentPosts);
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// This searches for users by name and checks if the current user follows them
app.get(`/${STUDENT_ID}/users`, async (req, res) => {
    try {
        const q = req.query.q;
        if (!q) return res.json([]);

        const users = db.collection('users');
        const matchingUsers = await users.find({ 
            username: { $regex: q, $options: 'i' } 
        }).project({ password: 0 }).toArray();

        // If logged in, check follow status
        if (req.session.userId) {
            const follows = db.collection('follows');
            const currentUserId = new ObjectId(req.session.userId);
            
            // Get list of user IDs currently being followed
            const following = await follows.find({ followerId: currentUserId }).toArray();
            const followingIds = new Set(following.map(f => f.followingId.toString()));

            // Add isFollowing flag
            matchingUsers.forEach(user => {
                user.isFollowing = followingIds.has(user._id.toString());
            });
        }
        
        res.json(matchingUsers);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// This allows the user to follow another user
app.post(`/${STUDENT_ID}/follow`, isAuthenticated, async (req, res) => {
    try {
        const { targetUserId } = req.body;
        if (!targetUserId) return res.status(400).json({ error: 'Target user ID required' });

        const currentUserId = new ObjectId(req.session.userId);
        const followingId = new ObjectId(targetUserId);

        if (currentUserId.equals(followingId)) {
            return res.status(400).json({ error: "Cannot follow yourself" });
        }

        const follows = db.collection('follows');
        
        const existing = await follows.findOne({ 
            followerId: currentUserId, 
            followingId: followingId 
        });

        if (existing) {
            return res.status(400).json({ message: 'Already following' });
        }

        await follows.insertOne({
            followerId: currentUserId,
            followingId: followingId
        });

        res.json({ message: 'Followed successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// This allows the user to unfollow a user they currently follow
app.delete(`/${STUDENT_ID}/follow`, isAuthenticated, async (req, res) => {
    try {
        // For DELETE requests, targetUserId comes from query string
        const targetUserId = req.query.targetUserId;
        
        console.log(`[DELETE /follow] Request from user ${req.session.userId}`);
        console.log(`[DELETE /follow] Query params:`, req.query);
        console.log(`[DELETE /follow] Body:`, req.body);
        console.log(`[DELETE /follow] Extracted targetUserId: ${targetUserId}`);
        
        if (!targetUserId) {
            console.error('[DELETE /follow] Missing targetUserId');
            return res.status(400).json({ error: 'Target user ID required' });
        }
        
        const currentUserId = new ObjectId(req.session.userId);
        let followingId;
        
        try {
            followingId = new ObjectId(targetUserId);
        } catch (err) {
            console.error('[DELETE /follow] Invalid ObjectId:', targetUserId);
            return res.status(400).json({ error: 'Invalid user ID format' });
        }

        const follows = db.collection('follows');
        
        console.log(`[DELETE /follow] Attempting to delete follow: followerId=${currentUserId}, followingId=${followingId}`);
        
        const result = await follows.deleteOne({ 
            followerId: currentUserId, 
            followingId: followingId 
        });

        console.log(`[DELETE /follow] Delete result:`, result);

        if (result.deletedCount === 0) {
            console.warn(`[DELETE /follow] No document deleted - user ${req.session.userId} was not following ${targetUserId}`);
            return res.status(400).json({ message: 'Not following this user' });
        }

        console.log(`[DELETE /follow] Successfully unfollowed ${targetUserId}`);
        res.json({ message: 'Unfollowed successfully' });
    } catch (err) {
        console.error('[DELETE /follow] Error:', err);
        res.status(500).json({ error: err.message });
    }
});

// This uploads a profile picture for the current user
app.post(`/${STUDENT_ID}/profile/upload`, isAuthenticated, upload.single('avatar'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }
        const profilePicPath = `/uploads/${req.file.filename}`;
        const users = db.collection('users');
        await users.updateOne(
            { _id: new ObjectId(req.session.userId) },
            { $set: { profilePic: profilePicPath } }
        );
        res.json({ message: 'Profile picture updated', profilePic: profilePicPath });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// This gets the list of users you're following and who follows you
app.get(`/${STUDENT_ID}/follow`, isAuthenticated, async (req, res) => {
    try {
        const currentUserId = new ObjectId(req.session.userId);
        const follows = db.collection('follows');
        const users = db.collection('users');

        // Get users you're following
        const followingRelations = await follows.find({ followerId: currentUserId }).toArray();
        const followingIds = followingRelations.map(f => f.followingId);
        
        const followingUsers = await users.find(
            { _id: { $in: followingIds } },
            { projection: { password: 0 } }
        ).toArray();

        // Get users who follow you
        const followerRelations = await follows.find({ followingId: currentUserId }).toArray();
        const followerIds = followerRelations.map(f => f.followerId);
        
        const followerUsers = await users.find(
            { _id: { $in: followerIds } },
            { projection: { password: 0 } }
        ).toArray();

        res.json({
            following: followingUsers,
            followers: followerUsers,
            followingCount: followingUsers.length,
            followersCount: followerUsers.length
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// This gets the current user's profile information and stats
app.get(`/${STUDENT_ID}/profile`, isAuthenticated, async (req, res) => {
    try {
        const currentUserId = new ObjectId(req.session.userId);
        const users = db.collection('users');
        const follows = db.collection('follows');

        const user = await users.findOne(
            { _id: currentUserId }, 
            { projection: { password: 0 } }
        );

        if (!user) {
            return res.status(404).json({ error: "User not found" });
        }

        // Count followers and following
        const followersCount = await follows.countDocuments({ followingId: currentUserId });
        const followingCount = await follows.countDocuments({ followerId: currentUserId });

        res.json({
            ...user,
            followersCount,
            followingCount
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}/${STUDENT_ID}`);
});
