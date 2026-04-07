# Azubi.de Email Scraper

A Puppeteer-based web scraper that extracts email addresses from azubi.de and exports them to an Excel file.

## Features

- Scrapes email addresses from multiple pages
- Extracts emails from text content and mailto links
- Exports results to Excel (.xlsx) format
- Includes email domain and scrape date
- Avoids duplicate emails

## Installation

```bash
npm install
```

## Usage

Run the scraper:

```bash
npm start
```

The scraper will:
1. Visit azubi.de and crawl up to 20 pages
2. Extract all email addresses found
3. Save results to `emails.xlsx`

## Configuration

Edit `scraper.js` to customize:

- `maxPagesToScrape`: Number of pages to crawl (default: 20)
- `filename`: Output Excel file name (default: 'emails.xlsx')

## Output

The Excel file contains:
- No.: Sequential number
- Email: Email address
- Domain: Email domain
- Scraped Date: Date of scraping

## Legal Notice

Please ensure you comply with:
- Website's robots.txt and terms of service
- GDPR and data protection regulations
- Ethical web scraping practices

Use responsibly and respect website resources.
