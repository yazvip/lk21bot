#!/bin/bash

# Script untuk Menjalankan Scraper LK21
echo "=== LK21 SCRAPER - START SCRAPING ==="
echo ""

echo "🚀 Memulai scraping LK21..."
echo ""

echo "📋 Konfigurasi Scraping:"
echo "- Job Name: tes"
echo "- Base URL: https://tv6.lk21official.cc/latest"
echo "- Pages to Scrape: 1"
echo ""

echo "🔧 Langkah-langkah:"
echo ""

echo "1. Pastikan server admin panel berjalan:"
echo "   - Server: http://localhost:3000"
echo "   - Dashboard: http://localhost:3000"
echo ""

echo "2. Buka admin panel di browser:"
echo "   http://localhost:3000"
echo ""

echo "3. Klik tab 'Scraper Control'"
echo ""

echo "4. Isi form 'Start New Scraping Job':"
echo "   - Job Name: tes"
echo "   - Base URL: https://tv6.lk21official.cc/latest"
echo "   - Pages to Scrape: 1"
echo ""

echo "5. Klik tombol 'Start Scraping'"
echo ""

echo "6. Monitor progress di 'Active Job Monitor'"
echo ""

echo "📊 Yang Akan Di-scrape:"
echo "- URL: https://tv6.lk21official.cc/latest"
echo "- Halaman: 1"
echo "- Kategori: Latest movies"
echo "- Data: Title, genre, year, duration, quality, poster, streams"
echo ""

echo "⏱️ Estimasi Waktu:"
echo "- 1 halaman: ~30 detik"
echo "- 10 film: ~2-3 menit"
echo "- Progress real-time via WebSocket"
echo ""

echo "📈 Monitoring:"
echo "- Real-time progress updates"
echo "- Total URLs, processed, successful, failed"
echo "- Error logs jika ada masalah"
echo ""

echo "🎯 Hasil Scraping:"
echo "- Data tersimpan di SQLite database"
echo "- Bisa dilihat di tab 'Movies Database'"
echo "- Export data jika diperlukan"
echo ""

echo "🔍 Troubleshooting:"
echo "- Jika error 'Cannot read properties of undefined':"
echo "  ✅ Sudah diperbaiki di database.js"
echo "- Jika scraping lambat:"
echo "  ✅ Concurrency sudah dioptimasi untuk Node.js 18"
echo "- Jika timeout:"
echo "  ✅ Timeout sudah disesuaikan (20 detik)"
echo ""

echo "=== SELESAI ==="
echo ""
echo "🚀 Admin panel siap digunakan!"
echo "📱 Buka: http://localhost:3000"
echo "🎬 Mulai scraping dengan klik 'Start Scraping'!"

