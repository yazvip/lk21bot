const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { createServer } = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { dbHelpers } = require('./database.js');
const { ScraperManager } = require('./scraper-manager.js');

const app = express();
const server = createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

const PORT = process.env.PORT || 3000;

// Middleware
app.use(helmet({
    contentSecurityPolicy: false // Disable for development
}));

app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Rate limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100 // limit each IP to 100 requests per windowMs
});
app.use('/api/', limiter);

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// Initialize scraper manager
const scraperManager = new ScraperManager(io);

// API Routes

// Settings endpoints
app.get('/api/settings', async (req, res) => {
    try {
        const settings = await dbHelpers.getAllSettings();
        const settingsObj = {};
        settings.forEach(setting => {
            settingsObj[setting.key] = setting.value;
        });
        res.json({ success: true, data: settingsObj });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/settings', async (req, res) => {
    try {
        const { settings } = req.body;
        for (const [key, value] of Object.entries(settings)) {
            await dbHelpers.setSetting(key, value);
        }
        res.json({ success: true, message: 'Settings updated successfully' });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Scraping jobs endpoints
app.get('/api/jobs', async (req, res) => {
    try {
        const jobs = await dbHelpers.getAllJobs();
        res.json({ success: true, data: jobs });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get('/api/jobs/:id', async (req, res) => {
    try {
        const job = await dbHelpers.getJob(req.params.id);
        if (!job) {
            return res.status(404).json({ success: false, error: 'Job not found' });
        }
        res.json({ success: true, data: job });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/jobs/start', async (req, res) => {
    try {
        const { job_name, base_url, pages_to_scrape } = req.body;
        
        if (!job_name || !base_url || !pages_to_scrape) {
            return res.status(400).json({ 
                success: false, 
                error: 'Missing required fields: job_name, base_url, pages_to_scrape' 
            });
        }

        const jobId = await dbHelpers.createJob({
            job_name,
            base_url,
            pages_to_scrape: parseInt(pages_to_scrape)
        });

        // Start scraping in background
        scraperManager.startScraping(jobId, {
            baseUrl: base_url,
            pagesToScrape: parseInt(pages_to_scrape)
        });

        res.json({ 
            success: true, 
            message: 'Scraping job started', 
            data: { jobId } 
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/jobs/:id/stop', async (req, res) => {
    try {
        const jobId = req.params.id;
        await scraperManager.stopScraping(jobId);
        await dbHelpers.completeJob(jobId, 'stopped');
        
        res.json({ success: true, message: 'Scraping job stopped' });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Movies endpoints
app.get('/api/movies', async (req, res) => {
    try {
        const { job_id, page = 1, limit = 10 } = req.query;
        
        if (job_id) {
            // If job filter is specified, use old method for compatibility
            const movies = await dbHelpers.getMoviesByJob(job_id);
            res.json({ success: true, data: movies });
        } else {
            // Use pagination for all movies
            const result = await dbHelpers.getMoviesPaginated(parseInt(page), parseInt(limit));
            res.json({ success: true, data: result.movies, pagination: result.pagination });
        }
        
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Movie CRUD endpoints
app.get('/api/movies/:id', async (req, res) => {
    try {
        const movie = await dbHelpers.getMovieById(req.params.id);
        if (!movie) {
            return res.status(404).json({ success: false, error: 'Movie not found' });
        }
        res.json({ success: true, data: movie });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.put('/api/movies/:id', async (req, res) => {
    try {
        const movieId = req.params.id;
        const movieData = req.body;
        
        await dbHelpers.updateMovie(movieId, movieData);
        res.json({ success: true, message: 'Movie updated successfully' });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.delete('/api/movies/:id', async (req, res) => {
    try {
        const movieId = req.params.id;
        
        await dbHelpers.deleteMovie(movieId);
        res.json({ success: true, message: 'Movie deleted successfully' });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get('/api/movies/:id/streams', async (req, res) => {
    try {
        const streams = await dbHelpers.dbAllHelper(`
            SELECT * FROM streams 
            WHERE movie_id = ? AND is_active = 1 
            ORDER BY created_at ASC
        `, [req.params.id]);
        
        res.json({ success: true, data: streams });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Logs endpoints
app.get('/api/jobs/:id/logs', async (req, res) => {
    try {
        const logs = await dbHelpers.getLogsByJob(req.params.id);
        res.json({ success: true, data: logs });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Delete job endpoint
app.delete('/api/jobs/:id', async (req, res) => {
    try {
        const jobId = req.params.id;
        
        // Check if job exists
        const job = await dbHelpers.getJob(jobId);
        if (!job) {
            return res.status(404).json({ success: false, error: 'Job not found' });
        }
        
        // Check if job is running
        if (job.status === 'running') {
            return res.status(400).json({ success: false, error: 'Cannot delete running job. Please stop it first.' });
        }
        
        // Delete job and related data
        await dbHelpers.deleteJob(jobId);
        
        res.json({ success: true, message: 'Job deleted successfully' });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Statistics endpoint
app.get('/api/stats', async (req, res) => {
    try {
        const stats = await dbHelpers.dbAllHelper(`
            SELECT 
                COUNT(DISTINCT m.id) as total_movies,
                COUNT(DISTINCT s.id) as total_streams,
                COUNT(DISTINCT j.id) as total_jobs,
                COUNT(DISTINCT CASE WHEN j.status = 'completed' THEN j.id END) as completed_jobs,
                COUNT(DISTINCT CASE WHEN j.status = 'running' THEN j.id END) as running_jobs
            FROM movies m
            LEFT JOIN streams s ON m.id = s.movie_id AND s.is_active = 1
            LEFT JOIN scraping_jobs j ON m.job_id = j.id
        `);
        
        res.json({ success: true, data: stats[0] });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ 
        status: 'ok', 
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        version: '1.0.0'
    });
});

// Serve admin panel
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Socket.IO connection handling
io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);
    
    socket.on('join-job', (jobId) => {
        socket.join(`job-${jobId}`);
        console.log(`Client ${socket.id} joined job ${jobId}`);
    });
    
    socket.on('disconnect', () => {
        console.log('Client disconnected:', socket.id);
    });
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ success: false, error: 'Something went wrong!' });
});

// 404 handler
app.use((req, res) => {
    res.status(404).json({ success: false, error: 'Route not found' });
});

// Start server
server.listen(PORT, () => {
    console.log(`🚀 LK21 Admin Panel running on port ${PORT}`);
    console.log(`📊 Dashboard: http://localhost:${PORT}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
    console.log('SIGTERM received, shutting down gracefully');
    server.close(() => {
        console.log('Process terminated');
    });
});

module.exports = { app, server, io };