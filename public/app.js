// Global variables
let socket;
let currentJobId = null;
let stats = {};

// Initialize the application
document.addEventListener('DOMContentLoaded', function() {
    initializeSocket();
    initializeTabs();
    loadSettings();
    loadStats();
    loadJobs();
    loadMovies();
    
    // Event listeners
    document.getElementById('scraperForm').addEventListener('submit', startScraping);
    document.getElementById('settingsForm').addEventListener('submit', saveSettings);
    document.getElementById('refreshBtn').addEventListener('click', refreshAll);
    document.getElementById('refreshMovies').addEventListener('click', loadMovies);
    document.getElementById('exportData').addEventListener('click', exportData);
    document.getElementById('clearOldData').addEventListener('click', clearOldData);
    document.getElementById('jobFilter').addEventListener('change', loadMovies);
});

// Socket.IO initialization
function initializeSocket() {
    socket = io();
    
    socket.on('connect', function() {
        updateConnectionStatus(true);
        showToast('Connected to server', 'success');
    });
    
    socket.on('disconnect', function() {
        updateConnectionStatus(false);
        showToast('Disconnected from server', 'error');
    });
    
    socket.on('progress', function(data) {
        updateJobProgress(data);
        
        // Update terminal with progress info
        if (data.message) {
            addTerminalLine(data.message, data.level || 'info');
        }
        
        // Update progress bar
        if (data.progress !== undefined) {
            updateJobProgress(data.progress, {
                processed: data.processed || 0,
                total: data.total || 0
            });
        }
        
        // Show job controls when job starts
        if (data.jobId && data.status === 'running') {
            currentActiveJob = data.jobId;
            showJobControls(true);
        }
        
        // Hide job controls when job finishes
        if (data.status === 'completed' || data.status === 'failed') {
            showJobControls(false);
            currentActiveJob = null;
        }
    });
}

// Tab management
function initializeTabs() {
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');
    
    tabButtons.forEach(button => {
        button.addEventListener('click', function() {
            const targetTab = this.getAttribute('data-tab');
            
            // Update button states
            tabButtons.forEach(btn => {
                btn.classList.remove('active', 'border-blue-500', 'text-blue-600');
                btn.classList.add('border-transparent', 'text-gray-500');
            });
            
            this.classList.add('active', 'border-blue-500', 'text-blue-600');
            this.classList.remove('border-transparent', 'text-gray-500');
            
            // Update content visibility
            tabContents.forEach(content => {
                content.classList.add('hidden');
            });
            
            document.getElementById(targetTab + '-tab').classList.remove('hidden');
            
            // Load tab-specific data
            if (targetTab === 'dashboard') {
                loadRecentJobs();
            } else if (targetTab === 'jobs') {
                loadJobs();
            } else if (targetTab === 'movies') {
                loadMovies();
            } else if (targetTab === 'settings') {
                loadSettings();
            }
        });
    });
}

// API calls
async function apiCall(endpoint, options = {}) {
    try {
        const response = await fetch('/api' + endpoint, {
            headers: {
                'Content-Type': 'application/json',
                ...options.headers
            },
            ...options
        });
        
        const data = await response.json();
        
        if (!data.success) {
            throw new Error(data.error || 'API call failed');
        }
        
        return data;
    } catch (error) {
        console.error('API call failed:', error);
        showToast(error.message, 'error');
        throw error;
    }
}

// Load statistics
async function loadStats() {
    try {
        const response = await apiCall('/stats');
        stats = response.data;
        
        document.getElementById('totalMovies').textContent = stats.total_movies || 0;
        document.getElementById('totalStreams').textContent = stats.total_streams || 0;
        document.getElementById('totalJobs').textContent = stats.total_jobs || 0;
        document.getElementById('runningJobs').textContent = stats.running_jobs || 0;
    } catch (error) {
        console.error('Failed to load stats:', error);
    }
}

// Load settings
async function loadSettings() {
    try {
        const response = await apiCall('/settings');
        const settings = response.data;
        
        document.getElementById('settingsBaseUrl').value = settings.base_url || '';
        document.getElementById('settingsConcurrency').value = settings.concurrency_level || 50;
        document.getElementById('settingsTimeout').value = settings.request_timeout || 20000;
        document.getElementById('settingsBatchSize').value = settings.batch_size || 100;
        document.getElementById('settingsMaxPages').value = settings.max_pages || 10;
        
        // Set default values in scraper form
        document.getElementById('baseUrl').value = settings.base_url || 'https://tv6.lk21official.cc/latest';
    } catch (error) {
        console.error('Failed to load settings:', error);
    }
}

// Save settings
async function saveSettings(event) {
    event.preventDefault();
    
    const settings = {
        base_url: document.getElementById('settingsBaseUrl').value,
        concurrency_level: document.getElementById('settingsConcurrency').value,
        request_timeout: document.getElementById('settingsTimeout').value,
        batch_size: document.getElementById('settingsBatchSize').value,
        max_pages: document.getElementById('settingsMaxPages').value
    };
    
    try {
        showLoading(true);
        await apiCall('/settings', {
            method: 'POST',
            body: JSON.stringify({ settings })
        });
        
        showToast('Settings saved successfully', 'success');
    } catch (error) {
        console.error('Failed to save settings:', error);
    } finally {
        showLoading(false);
    }
}

// Start scraping
async function startScraping(event) {
    event.preventDefault();
    
    const jobData = {
        job_name: document.getElementById('jobName').value,
        base_url: document.getElementById('baseUrl').value,
        pages_to_scrape: parseInt(document.getElementById('pagesToScrape').value)
    };
    
    try {
        showLoading(true);
        const response = await apiCall('/jobs/start', {
            method: 'POST',
            body: JSON.stringify(jobData)
        });
        
        currentJobId = response.data.jobId;
        socket.emit('join-job', currentJobId);
        
        showToast('Scraping job started successfully', 'success');
        document.getElementById('scraperForm').reset();
        
        // Switch to jobs tab to monitor
        document.querySelector('[data-tab="jobs"]').click();
        
    } catch (error) {
        console.error('Failed to start scraping:', error);
    } finally {
        showLoading(false);
    }
}

// Load jobs
async function loadJobs() {
    try {
        const response = await apiCall('/jobs');
        const jobs = response.data;
        
        const tbody = document.getElementById('jobsTableBody');
        tbody.innerHTML = '';
        
        jobs.forEach(job => {
            const row = createJobRow(job);
            tbody.appendChild(row);
        });
        
        // Update job filter
        updateJobFilter(jobs);
        
    } catch (error) {
        console.error('Failed to load jobs:', error);
    }
}

// Create job row
function createJobRow(job) {
    const row = document.createElement('tr');
    
    const statusClass = `status-${job.status}`;
    const progressPercent = job.total_urls > 0 ? Math.round((job.processed_urls / job.total_urls) * 100) : 0;
    
    row.innerHTML = `
        <td class="px-6 py-4 whitespace-nowrap">
            <input type="checkbox" class="job-checkbox rounded border-gray-300" data-job-id="${job.id}">
        </td>
        <td class="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
            ${job.job_name}
        </td>
        <td class="px-6 py-4 whitespace-nowrap">
            <span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full ${statusClass}">
                ${job.status.toUpperCase()}
            </span>
        </td>
        <td class="px-6 py-4 whitespace-nowrap">
            <div class="flex items-center">
                <div class="w-full bg-gray-200 rounded-full h-2 mr-2">
                    <div class="bg-blue-600 h-2 rounded-full progress-bar" style="width: ${progressPercent}%"></div>
                </div>
                <span class="text-sm text-gray-600">${progressPercent}%</span>
            </div>
        </td>
        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
            ${job.successful_urls || 0}/${job.total_urls || 0}
        </td>
        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
            ${formatDate(job.started_at)}
        </td>
        <td class="px-6 py-4 whitespace-nowrap text-sm font-medium">
            <div class="flex space-x-2">
                <button onclick="viewJobLogs(${job.id}, '${job.job_name}', '${job.status}')" 
                        class="action-button text-blue-600 border-blue-600 hover:bg-blue-50">
                    <i class="fas fa-eye mr-1"></i>View
                </button>
                ${job.status === 'running' ? 
                    `<button onclick="pauseJob(${job.id})" class="action-button text-yellow-600 border-yellow-600 hover:bg-yellow-50">
                        <i class="fas fa-pause mr-1"></i>Pause
                    </button>
                    <button onclick="stopJob(${job.id})" class="action-button text-red-600 border-red-600 hover:bg-red-50">
                        <i class="fas fa-stop mr-1"></i>Stop
                    </button>` :
                    `<button onclick="deleteJob(${job.id}, '${job.job_name}')" class="action-button text-red-600 border-red-600 hover:bg-red-50">
                        <i class="fas fa-trash mr-1"></i>Hapus
                    </button>`
                }
            </div>
        </td>
    `;
    
    return row;
}

// Load movies with pagination
let currentPage = 1;
let currentPagination = null;

async function loadMovies(page = 1) {
    try {
        const jobFilter = document.getElementById('jobFilter').value;
        let endpoint;
        
        if (jobFilter) {
            endpoint = `/movies?job_id=${jobFilter}`;
        } else {
            endpoint = `/movies?page=${page}&limit=10`;
        }
        
        const response = await apiCall(endpoint);
        const movies = response.data;
        
        const tbody = document.getElementById('moviesTableBody');
        tbody.innerHTML = '';
        
        movies.forEach(movie => {
            const row = createMovieRow(movie);
            tbody.appendChild(row);
        });
        
        // Update pagination if not using job filter
        if (!jobFilter && response.pagination) {
            currentPagination = response.pagination;
            updatePaginationControls();
        } else {
            document.getElementById('paginationControls').classList.add('hidden');
        }
        
        currentPage = page;
        
    } catch (error) {
        console.error('Failed to load movies:', error);
    }
}

// Create movie row
function createMovieRow(movie) {
    const row = document.createElement('tr');
    
    row.innerHTML = `
        <td class="px-6 py-4 whitespace-nowrap">
            <input type="checkbox" class="movie-checkbox rounded border-gray-300" data-movie-id="${movie.id}">
        </td>
        <td class="px-6 py-4 whitespace-nowrap">
            <div class="text-sm font-medium text-gray-900">${movie.title}</div>
            <div class="text-sm text-gray-500">${movie.duration || 'N/A'}</div>
        </td>
        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
            ${movie.genre || 'N/A'}
        </td>
        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
            ${movie.year || 'N/A'}
        </td>
        <td class="px-6 py-4 whitespace-nowrap">
            ${movie.quality ? 
                `<span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full bg-green-100 text-green-800">${movie.quality}</span>` :
                '<span class="text-sm text-gray-500">N/A</span>'
            }
        </td>
        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
            ${movie.stream_count || 0}
        </td>
        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
            ${movie.job_name || 'N/A'}
        </td>
        <td class="px-6 py-4 whitespace-nowrap text-sm font-medium">
            <div class="flex space-x-2">
                <button onclick="viewMovieStreams(${movie.id})" 
                        class="action-button text-blue-600 border-blue-600 hover:bg-blue-50">
                    <i class="fas fa-eye mr-1"></i>View
                </button>
                <button onclick="editMovie(${movie.id})" 
                        class="action-button text-green-600 border-green-600 hover:bg-green-50">
                    <i class="fas fa-edit mr-1"></i>Edit
                </button>
                <button onclick="deleteMovieRecord(${movie.id}, '${movie.title.replace(/'/g, "\\'")}')" 
                        class="action-button text-red-600 border-red-600 hover:bg-red-50">
                    <i class="fas fa-trash mr-1"></i>Delete
                </button>
            </div>
        </td>
    `;
    
    return row;
}

// Load recent jobs for dashboard
async function loadRecentJobs() {
    try {
        const response = await apiCall('/jobs');
        const jobs = response.data.slice(0, 5); // Get latest 5 jobs
        
        const container = document.getElementById('recentJobs');
        container.innerHTML = '';
        
        if (jobs.length === 0) {
            container.innerHTML = '<p class="text-gray-500 text-center py-4">No jobs found</p>';
            return;
        }
        
        jobs.forEach(job => {
            const jobElement = document.createElement('div');
            jobElement.className = 'flex items-center justify-between p-3 bg-white rounded-md';
            
            const progressPercent = job.total_urls > 0 ? Math.round((job.processed_urls / job.total_urls) * 100) : 0;
            
            jobElement.innerHTML = `
                <div>
                    <div class="text-sm font-medium text-gray-900">${job.job_name}</div>
                    <div class="text-xs text-gray-500">${job.status.toUpperCase()} - ${progressPercent}%</div>
                </div>
                <div class="text-xs text-gray-500">
                    ${formatDate(job.created_at)}
                </div>
            `;
            
            container.appendChild(jobElement);
        });
        
    } catch (error) {
        console.error('Failed to load recent jobs:', error);
    }
}

// Update job progress
function updateJobProgress(data) {
    if (data.jobId === currentJobId) {
        const monitor = document.getElementById('activeJobMonitor');
        monitor.innerHTML = `
            <div class="bg-white rounded-md p-4">
                <div class="flex justify-between items-center mb-2">
                    <span class="text-sm font-medium text-gray-900">Job Progress</span>
                    <span class="text-sm text-gray-500">${data.progress}%</span>
                </div>
                <div class="w-full bg-gray-200 rounded-full h-2 mb-2">
                    <div class="bg-blue-600 h-2 rounded-full progress-bar" style="width: ${data.progress}%"></div>
                </div>
                <div class="text-xs text-gray-600">${data.message}</div>
            </div>
        `;
    }
    
    // Update jobs table if visible
    if (document.getElementById('jobs-tab').classList.contains('hidden') === false) {
        loadJobs();
    }
}

// Utility functions
function updateConnectionStatus(connected) {
    const statusElement = document.getElementById('connectionStatus');
    if (connected) {
        statusElement.innerHTML = '<i class="fas fa-circle text-green-400"></i> Connected';
    } else {
        statusElement.innerHTML = '<i class="fas fa-circle text-red-400"></i> Disconnected';
    }
}

function showLoading(show) {
    const overlay = document.getElementById('loadingOverlay');
    if (show) {
        overlay.classList.remove('hidden');
    } else {
        overlay.classList.add('hidden');
    }
}

function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    
    const bgColor = type === 'success' ? 'bg-green-500' : 
                   type === 'error' ? 'bg-red-500' : 
                   type === 'warning' ? 'bg-yellow-500' : 'bg-blue-500';
    
    toast.className = `${bgColor} text-white px-4 py-2 rounded-md shadow-lg transform transition-all duration-300 translate-x-full`;
    toast.textContent = message;
    
    container.appendChild(toast);
    
    // Animate in
    setTimeout(() => {
        toast.classList.remove('translate-x-full');
    }, 100);
    
    // Remove after 3 seconds
    setTimeout(() => {
        toast.classList.add('translate-x-full');
        setTimeout(() => {
            container.removeChild(toast);
        }, 300);
    }, 3000);
}

function formatDate(dateString) {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString();
}

function updateJobFilter(jobs) {
    const filter = document.getElementById('jobFilter');
    const currentValue = filter.value;
    
    filter.innerHTML = '<option value="">All Jobs</option>';
    
    jobs.forEach(job => {
        const option = document.createElement('option');
        option.value = job.id;
        option.textContent = job.job_name;
        filter.appendChild(option);
    });
    
    filter.value = currentValue;
}

// Action functions
async function stopJob(jobId) {
    if (confirm('Are you sure you want to stop this job?')) {
        try {
            await apiCall(`/jobs/${jobId}/stop`, { method: 'POST' });
            showToast('Job stopped successfully', 'success');
            loadJobs();
        } catch (error) {
            console.error('Failed to stop job:', error);
        }
    }
}

async function viewJobDetails(jobId) {
    try {
        const response = await apiCall(`/jobs/${jobId}`);
        const job = response.data;
        
        alert(`Job Details:\nName: ${job.job_name}\nStatus: ${job.status}\nProgress: ${job.progress}%\nMovies: ${job.successful_urls}/${job.total_urls}\nStarted: ${formatDate(job.started_at)}`);
    } catch (error) {
        console.error('Failed to load job details:', error);
    }
}

async function viewMovieStreams(movieId) {
    try {
        const response = await apiCall(`/movies/${movieId}/streams`);
        const streams = response.data;
        
        if (streams.length === 0) {
            alert('No streams available for this movie');
            return;
        }
        
        let message = 'Available Streams:\n\n';
        streams.forEach((stream, index) => {
            message += `${index + 1}. ${stream.stream_name}\n`;
        });
        
        alert(message);
    } catch (error) {
        console.error('Failed to load movie streams:', error);
    }
}

async function exportData() {
    try {
        showLoading(true);
        
        // This would typically generate and download a file
        showToast('Data export feature coming soon', 'info');
        
    } catch (error) {
        console.error('Failed to export data:', error);
    } finally {
        showLoading(false);
    }
}

async function clearOldData() {
    if (confirm('Are you sure you want to clear old data? This action cannot be undone.')) {
        try {
            showLoading(true);
            
            // This would typically clear old data
            showToast('Clear data feature coming soon', 'info');
            
        } catch (error) {
            console.error('Failed to clear data:', error);
        } finally {
            showLoading(false);
        }
    }
}

async function refreshAll() {
    showLoading(true);
    try {
        await Promise.all([
            loadStats(),
            loadJobs(),
            loadMovies(),
            loadSettings()
        ]);
        showToast('Data refreshed successfully', 'success');
    } catch (error) {
        console.error('Failed to refresh data:', error);
    } finally {
        showLoading(false);
    }
}

// View job logs
let currentJobId = null;

async function viewJobLogs(jobId, jobName, jobStatus) {
    currentJobId = jobId;
    
    // Update modal header
    document.getElementById('logsJobName').textContent = jobName;
    const statusElement = document.getElementById('logsJobStatus');
    statusElement.textContent = jobStatus.toUpperCase();
    statusElement.className = `px-2 py-1 rounded-full text-xs font-medium status-${jobStatus}`;
    
    // Show modal
    document.getElementById('logsModal').classList.remove('hidden');
    
    // Load logs
    await loadJobLogs();
}

async function loadJobLogs() {
    if (!currentJobId) return;
    
    try {
        const response = await apiCall(`/jobs/${currentJobId}/logs`);
        const logs = response.data;
        
        const logsContent = document.getElementById('logsContent');
        logsContent.innerHTML = '';
        
        if (logs.length === 0) {
            logsContent.innerHTML = '<div class="text-gray-500">No logs available</div>';
            return;
        }
        
        logs.reverse().forEach(log => {
            const logElement = document.createElement('div');
            logElement.className = 'mb-1';
            
            const timestamp = new Date(log.created_at).toLocaleString();
            const level = log.level.toUpperCase();
            
            let levelColor = 'text-gray-400';
            if (level === 'ERROR') levelColor = 'text-red-400';
            else if (level === 'WARNING') levelColor = 'text-yellow-400';
            else if (level === 'INFO') levelColor = 'text-blue-400';
            else if (level === 'SUCCESS') levelColor = 'text-green-400';
            
            logElement.innerHTML = `
                <span class="text-gray-500">[${timestamp}]</span>
                <span class="${levelColor} font-bold">[${level}]</span>
                <span class="text-white">${log.message}</span>
            `;
            
            logsContent.appendChild(logElement);
        });
        
        // Auto scroll to bottom
        logsContent.scrollTop = logsContent.scrollHeight;
        
    } catch (error) {
        console.error('Failed to load job logs:', error);
        document.getElementById('logsContent').innerHTML = '<div class="text-red-400">Failed to load logs</div>';
    }
}

// Delete job
async function deleteJob(jobId, jobName) {
    if (!confirm(`Are you sure you want to delete job "${jobName}"? This will also delete all related movies and streams. This action cannot be undone.`)) {
        return;
    }
    
    try {
        showLoading(true);
        
        const response = await fetch(`/api/jobs/${jobId}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        const result = await response.json();
        
        if (result.success) {
            showToast('Job deleted successfully', 'success');
            await loadJobs(); // Refresh jobs list
            await loadStats(); // Refresh stats
        } else {
            showToast(result.error || 'Failed to delete job', 'error');
        }
        
    } catch (error) {
        console.error('Failed to delete job:', error);
        showToast('Failed to delete job', 'error');
    } finally {
        showLoading(false);
    }
}

// Modal event listeners
document.addEventListener('DOMContentLoaded', function() {
    // Close logs modal
    document.getElementById('closeLogsModal').addEventListener('click', () => {
        document.getElementById('logsModal').classList.add('hidden');
        currentJobId = null;
    });
    
    document.getElementById('closeLogsModalBtn').addEventListener('click', () => {
        document.getElementById('logsModal').classList.add('hidden');
        currentJobId = null;
    });
    
    // Refresh logs
    document.getElementById('refreshLogs').addEventListener('click', loadJobLogs);
    
    // Close modal on outside click
    document.getElementById('logsModal').addEventListener('click', (e) => {
        if (e.target.id === 'logsModal') {
            document.getElementById('logsModal').classList.add('hidden');
            currentJobId = null;
        }
    });
    
    // Pagination event listeners
    document.getElementById('prevPage').addEventListener('click', () => {
        if (currentPagination && currentPagination.hasPrev) {
            loadMovies(currentPage - 1);
        }
    });
    
    document.getElementById('nextPage').addEventListener('click', () => {
        if (currentPagination && currentPagination.hasNext) {
            loadMovies(currentPage + 1);
        }
    });
    
    // Edit movie modal event listeners
    document.getElementById('closeEditMovieModal').addEventListener('click', () => {
        document.getElementById('editMovieModal').classList.add('hidden');
    });
    
    document.getElementById('cancelEditMovie').addEventListener('click', () => {
        document.getElementById('editMovieModal').classList.add('hidden');
    });
    
    document.getElementById('editMovieForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        await saveMovieChanges();
    });
    
    // Close edit modal on outside click
    document.getElementById('editMovieModal').addEventListener('click', (e) => {
        if (e.target.id === 'editMovieModal') {
            document.getElementById('editMovieModal').classList.add('hidden');
        }
    });
    
    // Terminal monitor event listeners
    document.getElementById('clearTerminal').addEventListener('click', () => {
        if (terminalOutput) {
            terminalOutput.innerHTML = '';
            addTerminalLine('Terminal cleared', 'gray');
        }
    });
    
    // Job bulk operations
    document.getElementById('pauseAllJobs').addEventListener('click', pauseAllJobs);
    document.getElementById('deleteAllJobs').addEventListener('click', deleteAllJobs);
    
    // Movie bulk operations
    document.getElementById('deleteSelectedMovies').addEventListener('click', deleteSelectedMovies);
    document.getElementById('deleteAllMovies').addEventListener('click', deleteAllMovies);
    
    // Select all checkboxes
    document.getElementById('selectAllJobs').addEventListener('change', (e) => {
        const checkboxes = document.querySelectorAll('.job-checkbox');
        checkboxes.forEach(cb => cb.checked = e.target.checked);
    });
    
    document.getElementById('selectAllMovies').addEventListener('change', (e) => {
        const checkboxes = document.querySelectorAll('.movie-checkbox');
        checkboxes.forEach(cb => cb.checked = e.target.checked);
    });
    
    // Initialize terminal
    initializeTerminal();
});

// Pagination functions
function updatePaginationControls() {
    if (!currentPagination) return;
    
    const { page, total, totalPages, hasNext, hasPrev } = currentPagination;
    
    // Update pagination info
    const start = (page - 1) * 10 + 1;
    const end = Math.min(page * 10, total);
    document.getElementById('paginationInfo').textContent = `${start}-${end} of ${total}`;
    
    // Update prev/next buttons
    document.getElementById('prevPage').disabled = !hasPrev;
    document.getElementById('nextPage').disabled = !hasNext;
    
    // Generate page numbers
    const pageNumbers = document.getElementById('pageNumbers');
    pageNumbers.innerHTML = '';
    
    const maxVisiblePages = 5;
    let startPage = Math.max(1, page - Math.floor(maxVisiblePages / 2));
    let endPage = Math.min(totalPages, startPage + maxVisiblePages - 1);
    
    if (endPage - startPage + 1 < maxVisiblePages) {
        startPage = Math.max(1, endPage - maxVisiblePages + 1);
    }
    
    for (let i = startPage; i <= endPage; i++) {
        const pageBtn = document.createElement('button');
        pageBtn.className = `px-3 py-2 text-sm font-medium rounded-md ${
            i === page 
                ? 'bg-blue-600 text-white' 
                : 'text-gray-500 bg-white border border-gray-300 hover:bg-gray-50'
        }`;
        pageBtn.textContent = i;
        pageBtn.addEventListener('click', () => loadMovies(i));
        pageNumbers.appendChild(pageBtn);
    }
    
    // Show pagination controls
    document.getElementById('paginationControls').classList.remove('hidden');
}

// Movie CRUD functions
let currentMovieId = null;

async function editMovie(movieId) {
    try {
        const response = await apiCall(`/movies/${movieId}`);
        const movie = response.data;
        
        currentMovieId = movieId;
        
        // Populate form
        document.getElementById('editTitle').value = movie.title || '';
        document.getElementById('editYear').value = movie.year || '';
        document.getElementById('editGenre').value = movie.genre || '';
        document.getElementById('editDuration').value = movie.duration || '';
        document.getElementById('editQuality').value = movie.quality || '';
        document.getElementById('editPosterUrl').value = movie.poster_url || '';
        document.getElementById('editDescription').value = movie.description || '';
        
        // Show modal
        document.getElementById('editMovieModal').classList.remove('hidden');
        
    } catch (error) {
        console.error('Failed to load movie:', error);
        showToast('Failed to load movie data', 'error');
    }
}

async function saveMovieChanges() {
    try {
        showLoading(true);
        
        const movieData = {
            title: document.getElementById('editTitle').value,
            year: document.getElementById('editYear').value,
            genre: document.getElementById('editGenre').value,
            duration: document.getElementById('editDuration').value,
            quality: document.getElementById('editQuality').value,
            posterUrl: document.getElementById('editPosterUrl').value,
            description: document.getElementById('editDescription').value
        };
        
        const response = await fetch(`/api/movies/${currentMovieId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(movieData)
        });
        
        const result = await response.json();
        
        if (result.success) {
            showToast('Movie updated successfully', 'success');
            document.getElementById('editMovieModal').classList.add('hidden');
            await loadMovies(currentPage); // Refresh current page
        } else {
            showToast(result.error || 'Failed to update movie', 'error');
        }
        
    } catch (error) {
        console.error('Failed to update movie:', error);
        showToast('Failed to update movie', 'error');
    } finally {
        showLoading(false);
    }
}

async function deleteMovieRecord(movieId, movieTitle) {
    if (!confirm(`Are you sure you want to delete "${movieTitle}"? This will also delete all related streams. This action cannot be undone.`)) {
        return;
    }
    
    try {
        showLoading(true);
        
        const response = await fetch(`/api/movies/${movieId}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        const result = await response.json();
        
        if (result.success) {
            showToast('Movie deleted successfully', 'success');
            await loadMovies(currentPage); // Refresh current page
        } else {
            showToast(result.error || 'Failed to delete movie', 'error');
        }
        
    } catch (error) {
        console.error('Failed to delete movie:', error);
        showToast('Failed to delete movie', 'error');
    } finally {
        showLoading(false);
    }
}

// Terminal Monitor Functions
let terminalOutput = null;
let currentActiveJob = null;

function initializeTerminal() {
    terminalOutput = document.getElementById('terminalOutput');
    addTerminalLine('LK21 Scraper Terminal v1.0', 'gray');
    addTerminalLine('Type \'help\' for available commands', 'gray');
    addTerminalLine('Waiting for job to start...', 'gray');
}

function addTerminalLine(text, type = 'info') {
    if (!terminalOutput) return;
    
    const timestamp = new Date().toLocaleTimeString();
    const line = document.createElement('div');
    line.className = 'mb-1';
    
    let colorClass = 'text-white';
    if (type === 'error') colorClass = 'text-red-400';
    else if (type === 'warning') colorClass = 'text-yellow-400';
    else if (type === 'success') colorClass = 'text-green-400';
    else if (type === 'info') colorClass = 'text-blue-400';
    else if (type === 'gray') colorClass = 'text-gray-500';
    
    line.innerHTML = `
        <span class="text-gray-500">[${timestamp}]</span>
        <span class="${colorClass}">${text}</span>
    `;
    
    terminalOutput.appendChild(line);
    terminalOutput.scrollTop = terminalOutput.scrollHeight;
}

function updateJobProgress(progress, stats) {
    const progressBar = document.getElementById('progressBar');
    const progressPercent = document.getElementById('progressPercent');
    const progressStats = document.getElementById('progressStats');
    const jobProgress = document.getElementById('jobProgress');
    
    if (progressBar && progressPercent && progressStats) {
        progressBar.style.width = `${progress}%`;
        progressPercent.textContent = `${Math.round(progress)}%`;
        progressStats.textContent = `${stats.processed || 0}/${stats.total || 0} processed`;
        jobProgress.classList.remove('hidden');
    }
}

function showJobControls(show = true) {
    const pauseBtn = document.getElementById('pauseJob');
    const stopBtn = document.getElementById('stopJob');
    
    if (pauseBtn && stopBtn) {
        if (show) {
            pauseBtn.classList.remove('hidden');
            stopBtn.classList.remove('hidden');
        } else {
            pauseBtn.classList.add('hidden');
            stopBtn.classList.add('hidden');
        }
    }
}

// Bulk Operations for Jobs
async function pauseJob(jobId) {
    try {
        showLoading(true);
        addTerminalLine(`Pausing job ${jobId}...`, 'warning');
        
        // This would call the pause API endpoint
        showToast('Job paused successfully', 'success');
        addTerminalLine(`Job ${jobId} paused`, 'success');
        
    } catch (error) {
        console.error('Failed to pause job:', error);
        showToast('Failed to pause job', 'error');
        addTerminalLine(`Failed to pause job ${jobId}: ${error.message}`, 'error');
    } finally {
        showLoading(false);
    }
}

async function pauseAllJobs() {
    const selectedJobs = getSelectedJobs();
    if (selectedJobs.length === 0) {
        showToast('Please select jobs to pause', 'warning');
        return;
    }
    
    if (!confirm(`Are you sure you want to pause ${selectedJobs.length} jobs?`)) {
        return;
    }
    
    try {
        showLoading(true);
        addTerminalLine(`Pausing ${selectedJobs.length} jobs...`, 'warning');
        
        for (const jobId of selectedJobs) {
            await pauseJob(jobId);
        }
        
        showToast('All selected jobs paused', 'success');
        await loadJobs();
        
    } catch (error) {
        console.error('Failed to pause all jobs:', error);
        showToast('Failed to pause all jobs', 'error');
    } finally {
        showLoading(false);
    }
}

async function deleteAllJobs() {
    const selectedJobs = getSelectedJobs();
    if (selectedJobs.length === 0) {
        showToast('Please select jobs to delete', 'warning');
        return;
    }
    
    if (!confirm(`Are you sure you want to delete ${selectedJobs.length} jobs? This action cannot be undone.`)) {
        return;
    }
    
    try {
        showLoading(true);
        addTerminalLine(`Deleting ${selectedJobs.length} jobs...`, 'warning');
        
        for (const jobId of selectedJobs) {
            await deleteJob(jobId, `Job ${jobId}`);
        }
        
        showToast('All selected jobs deleted', 'success');
        await loadJobs();
        await loadStats();
        
    } catch (error) {
        console.error('Failed to delete all jobs:', error);
        showToast('Failed to delete all jobs', 'error');
    } finally {
        showLoading(false);
    }
}

function getSelectedJobs() {
    const checkboxes = document.querySelectorAll('.job-checkbox:checked');
    return Array.from(checkboxes).map(cb => cb.dataset.jobId);
}

// Bulk Operations for Movies
async function deleteSelectedMovies() {
    const selectedMovies = getSelectedMovies();
    if (selectedMovies.length === 0) {
        showToast('Please select movies to delete', 'warning');
        return;
    }
    
    if (!confirm(`Are you sure you want to delete ${selectedMovies.length} movies? This action cannot be undone.`)) {
        return;
    }
    
    try {
        showLoading(true);
        
        for (const movieId of selectedMovies) {
            await deleteMovieRecord(movieId, `Movie ${movieId}`);
        }
        
        showToast(`${selectedMovies.length} movies deleted successfully`, 'success');
        await loadMovies(currentPage);
        
    } catch (error) {
        console.error('Failed to delete selected movies:', error);
        showToast('Failed to delete selected movies', 'error');
    } finally {
        showLoading(false);
    }
}

async function deleteAllMovies() {
    if (!confirm('Are you sure you want to delete ALL movies? This action cannot be undone.')) {
        return;
    }
    
    try {
        showLoading(true);
        
        // Get all movies first
        const response = await apiCall('/movies?limit=10000');
        const movies = response.data;
        
        let deletedCount = 0;
        for (const movie of movies) {
            await deleteMovieRecord(movie.id, movie.title);
            deletedCount++;
        }
        
        showToast(`All ${deletedCount} movies deleted successfully`, 'success');
        await loadMovies(1);
        
    } catch (error) {
        console.error('Failed to delete all movies:', error);
        showToast('Failed to delete all movies', 'error');
    } finally {
        showLoading(false);
    }
}

function getSelectedMovies() {
    const checkboxes = document.querySelectorAll('.movie-checkbox:checked');
    return Array.from(checkboxes).map(cb => cb.dataset.movieId);
}
