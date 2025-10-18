const axios = require('axios');
const cheerio = require('cheerio');
const pLimit = require('p-limit');
const { dbHelpers } = require('./database.js');

class ScraperManager {
    constructor(io) {
        this.io = io;
        this.activeJobs = new Map();
        this.isScraping = false;
    }

    async startScraping(jobId, config) {
        if (this.activeJobs.has(jobId)) {
            throw new Error('Job is already running');
        }

        this.activeJobs.set(jobId, {
            status: 'running',
            progress: 0,
            config
        });

        try {
            await this.scrapeJob(jobId, config);
        } catch (error) {
            console.error(`Job ${jobId} failed:`, error);
            await dbHelpers.completeJob(jobId, 'failed');
            await dbHelpers.addLog(jobId, 'error', `Job failed: ${error.message}`);
            this.activeJobs.delete(jobId);
        }
    }

    async stopScraping(jobId) {
        if (this.activeJobs.has(jobId)) {
            this.activeJobs.get(jobId).status = 'stopping';
            await dbHelpers.addLog(jobId, 'info', 'Job stop requested');
        }
    }

    async scrapeJob(jobId, config) {
        const { baseUrl, pagesToScrape } = config;
        
        await dbHelpers.addLog(jobId, 'info', `Starting scraping job: ${baseUrl}`);
        
        // Get settings
        const concurrencyLevel = parseInt(await dbHelpers.getSetting('concurrency_level')) || 30;
        const requestTimeout = parseInt(await dbHelpers.getSetting('request_timeout')) || 15000;
        const batchSize = parseInt(await dbHelpers.getSetting('batch_size')) || 50;

        // Phase 1: Collect URLs
        await this.updateProgress(jobId, 0, 'Collecting URLs...', 'info', { processed: 0, total: pagesToScrape });
        const urls = await this.collectUrls(baseUrl, pagesToScrape, jobId);
        
        if (urls.length === 0) {
            throw new Error('No URLs found to scrape');
        }

        await dbHelpers.updateJobStats(jobId, {
            total_urls: urls.length,
            processed_urls: 0,
            successful_urls: 0,
            failed_urls: 0
        });

        await dbHelpers.addLog(jobId, 'info', `Found ${urls.length} URLs to process`);

        // Phase 2: Process movies
        await this.updateProgress(jobId, 10, 'Processing movies...', 'info', { processed: 0, total: urls.length });
        await this.processMovies(jobId, urls, concurrencyLevel, requestTimeout, batchSize);

        // Complete job
        await dbHelpers.completeJob(jobId, 'completed');
        await this.updateProgress(jobId, 100, 'Scraping completed!', 'success', { processed: urls.length, total: urls.length });
        await dbHelpers.addLog(jobId, 'info', 'Scraping job completed successfully');
        
        this.activeJobs.delete(jobId);
    }

    async collectUrls(baseUrl, pagesToScrape, jobId) {
        const urls = [];
        
        for (let page = 1; page <= pagesToScrape; page++) {
            if (this.activeJobs.get(jobId)?.status === 'stopping') {
                throw new Error('Job stopped by user');
            }

            const pageUrls = await this.fetchUrlsFromPage(page, baseUrl);
            urls.push(...pageUrls);
            
            const progress = Math.min(10, (page / pagesToScrape) * 10);
            await this.updateProgress(jobId, progress, `Collected URLs from page ${page}/${pagesToScrape}`, 'info', { processed: page, total: pagesToScrape });
            
            await dbHelpers.addLog(jobId, 'info', `Page ${page}: Found ${pageUrls.length} URLs`);
        }

        return [...new Set(urls)]; // Remove duplicates
    }

    async fetchUrlsFromPage(pageNum, baseUrl) {
        let pageUrl;
        if (pageNum === 1) {
            pageUrl = baseUrl;
        } else {
            const separator = baseUrl.includes('?') ? '&' : '?';
            pageUrl = `${baseUrl}${separator}page=${pageNum}`;
        }
        
        try {
            const response = await axios.get(pageUrl, { 
                timeout: 15000,
                maxRedirects: 5,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
                }
            });
            
            const $ = cheerio.load(response.data);
            const urls = [];
            
            // Look for movie articles
            $('article[itemscope][itemtype*="Movie"], .movie-item, .film-item').each((_, article) => {
                const $article = $(article);
                
                let linkElement = $article.find('a[href]').first();
                if (!linkElement.length) {
                    linkElement = $article.find('figure a[href], .poster a[href], h3 a[href]').first();
                }
                
                if (linkElement.length) {
                    let href = linkElement.attr('href');
                    
                    if (href && href.startsWith('/')) {
                        href = 'https://tv6.lk21official.cc' + href;
                    }
                    
                    if (href && href.includes('tv6.lk21official.cc')) {
                        urls.push(href);
                    }
                }
            });
            
            // Fallback
            if (urls.length === 0) {
                $('a[href*="/movie/"], a[href*="/film/"], a[href*="/watch/"]').each((_, element) => {
                    let href = $(element).attr('href');
                    if (href && href.startsWith('/')) {
                        href = 'https://tv6.lk21official.cc' + href;
                    }
                    if (href && href.includes('tv6.lk21official.cc')) {
                        urls.push(href);
                    }
                });
            }
            
            return [...new Set(urls)];
        } catch (error) {
            console.warn(`Warning: Could not fetch URLs from page ${pageNum}: ${error.message}`);
            return [];
        }
    }

    async processMovies(jobId, urls, concurrencyLevel, requestTimeout, batchSize) {
        const limit = pLimit(concurrencyLevel);
        let processedCount = 0;
        let successfulCount = 0;
        let failedCount = 0;

        for (let i = 0; i < urls.length; i += batchSize) {
            if (this.activeJobs.get(jobId)?.status === 'stopping') {
                throw new Error('Job stopped by user');
            }

            const batchUrls = urls.slice(i, i + batchSize);
            
            const batchPromises = batchUrls.map(url => 
                limit(() => this.processSingleMovie(jobId, url))
            );

            const batchResults = await Promise.all(batchPromises);
            
            for (const result of batchResults) {
                processedCount++;
                if (result) {
                    successfulCount++;
                } else {
                    failedCount++;
                }
                
                // Update progress
                const progress = 10 + ((processedCount / urls.length) * 90);
                await this.updateProgress(jobId, Math.min(100, progress), 
                    `Processed ${processedCount}/${urls.length} movies`, 'info', { processed: processedCount, total: urls.length });
                
                // Update database stats
                await dbHelpers.updateJobStats(jobId, {
                    total_urls: urls.length,
                    processed_urls: processedCount,
                    successful_urls: successfulCount,
                    failed_urls: failedCount
                });
            }
        }
    }

    async processSingleMovie(jobId, url) {
        try {
            const response = await axios.get(url, { 
                timeout: 15000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
                }
            });
            
            const $ = cheerio.load(response.data);
            
            // Extract movie information from .movie-info section
            const movieInfo = $('.movie-info');
            
            // Extract title from h1 inside .movie-info
            const titleElement = movieInfo.find('h1').first();
            const title = titleElement.text().trim();
            
            // Extract info tags (age rating, quality, duration)
            const infoTags = movieInfo.find('.info-tag span');
            const ageRating = infoTags.eq(0).text().trim();
            const quality = infoTags.eq(1).text().trim();
            const resolution = infoTags.eq(2).text().trim();
            const duration = infoTags.eq(3).text().trim();
            
            // Extract genres from .tag-list
            const genres = [];
            movieInfo.find('.tag-list .tag a').each((_, element) => {
                const genre = $(element).text().trim();
                if (genre) {
                    genres.push(genre);
                }
            });
            
            // Extract year from title (e.g., "The Time That Remains (2025)")
            const yearMatch = title.match(/\((\d{4})\)/);
            const year = yearMatch ? yearMatch[1] : '';
            
            // Extract description from .synopsis
            const description = movieInfo.find('.synopsis').text().trim();
            
            // Extract poster URL
            const posterImg = movieInfo.find('img[src*="poster"]').first();
            const posterUrl = posterImg.attr('src') || posterImg.attr('data-src');
            
            // Extract post ID from player data attributes
            const playerWrapper = $('.player-wrapper');
            const postId = playerWrapper.find('[data-post_id]').attr('data-post_id') ||
                          playerWrapper.find('.main-player').attr('data-post_id');
            
            // Fallback: extract from URL
            let extractedPostId = postId;
            if (!extractedPostId) {
                const urlMatch = url.match(/\/([^\/]+)\/?$/);
                if (urlMatch) {
                    extractedPostId = urlMatch[1];
                }
            }

            if (!title || !extractedPostId) {
                console.warn(`Missing title or postId for ${url}`);
                return null;
            }

            // Save movie to database
            const movieId = await dbHelpers.saveMovie(jobId, {
                sourceUrl: url,
                postId: extractedPostId,
                title: title,
                genre: genres.join(', '),
                year: year,
                duration: duration,
                quality: `${quality} ${resolution}`.trim(),
                posterUrl: posterUrl,
                description: description
            });

            // Extract streams from player options
            const streams = await this.extractStreamsFromPlayer($);
            if (streams.length > 0) {
                await dbHelpers.saveStreams(movieId, streams);
            }

            return { movieId, title, streams: streams.length };
        } catch (error) {
            console.warn(`Failed to process movie ${url}: ${error.message}`);
            return null;
        }
    }

    async extractStreamsFromPlayer($) {
        const streams = [];
        
        // Extract streams from player options (#player-list)
        const playerList = $('#player-list');
        if (playerList.length) {
            playerList.find('li a').each((_, element) => {
                const $link = $(element);
                const streamName = $link.text().trim();
                const streamUrl = $link.attr('data-url') || $link.attr('href');
                
                // Filter out cloud.hownetwork.xyz streams
                if (streamName && streamUrl && streamUrl.includes('http') && !streamUrl.includes('cloud.hownetwork.xyz')) {
                    streams.push({
                        name: streamName,
                        embedUrl: streamUrl
                    });
                }
            });
        }
        
        // Extract streams from player select dropdown
        const playerSelect = $('#player-select');
        if (playerSelect.length) {
            playerSelect.find('option').each((_, element) => {
                const $option = $(element);
                const streamName = $option.text().trim();
                const streamUrl = $option.val();
                
                // Filter out cloud.hownetwork.xyz streams
                if (streamName && streamUrl && streamUrl.includes('http') && !streamUrl.includes('cloud.hownetwork.xyz')) {
                    // Avoid duplicates
                    const exists = streams.some(s => s.embedUrl === streamUrl);
                    if (!exists) {
                        streams.push({
                            name: streamName,
                            embedUrl: streamUrl
                        });
                    }
                }
            });
        }
        
        // Fallback: check for main player iframe (but filter out cloud.hownetwork.xyz)
        const mainPlayer = $('#main-player');
        if (mainPlayer.length) {
            const src = mainPlayer.attr('src');
            if (src && src.includes('http') && !src.includes('cloud.hownetwork.xyz')) {
                const exists = streams.some(s => s.embedUrl === src);
                if (!exists) {
                    streams.push({
                        name: 'Main Player',
                        embedUrl: src
                    });
                }
            }
        }

        return streams;
    }

    async updateProgress(jobId, progress, message, level = 'info', stats = {}) {
        await dbHelpers.updateJobProgress(jobId, progress);
        
        // Emit to WebSocket clients
        this.io.to(`job-${jobId}`).emit('progress', {
            jobId,
            progress,
            message,
            level,
            processed: stats.processed || 0,
            total: stats.total || 0,
            timestamp: new Date().toISOString()
        });
    }
}

module.exports = { ScraperManager };