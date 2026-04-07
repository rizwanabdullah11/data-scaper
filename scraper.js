const puppeteer = require('puppeteer');
const XLSX = require('xlsx');

// Email regex pattern
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

async function collectJobListings(page, maxListings = 20) {
  console.log('Step 1: Collecting job listing URLs...');
  const jobUrls = new Set();
  let pageNum = 1;
  
  while (jobUrls.size < maxListings) {
    const url = pageNum === 1 
      ? 'https://www.azubi.de/ausbildungsplatz'
      : `https://www.azubi.de/ausbildungsplatz?page=${pageNum}`;
    
    console.log(`Scanning page ${pageNum}...`);
    
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(1000);
      
      // Accept cookies if present (only on first page)
      if (pageNum === 1) {
        try {
          const buttons = await page.$$('button');
          for (const button of buttons) {
            const text = await page.evaluate(el => el.innerText, button);
            if (text && text.includes('akzeptieren')) {
              await button.click();
              await page.waitForTimeout(1000);
              break;
            }
          }
        } catch (e) {}
      }
      
      // Extract job listing URLs
      const newUrls = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[href*="/ausbildungsplatz/"]'));
        return links
          .map(a => a.href)
          .filter(href => href.match(/\/ausbildungsplatz\/\d+-/));
      });
      
      if (newUrls.length === 0) {
        break;
      }
      
      newUrls.forEach(url => jobUrls.add(url));
      console.log(`  Found ${newUrls.length} listings (Total: ${jobUrls.size})`);
      
      if (jobUrls.size >= maxListings) break;
      
      pageNum++;
      
    } catch (error) {
      console.error(`Error on page ${pageNum}:`, error.message);
      break;
    }
  }
  
  return Array.from(jobUrls).slice(0, maxListings);
}

async function extractEmailFromJobPage(page, jobUrl) {
  try {
    await page.goto(jobUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(800);
    
    // Extract all page content
    const pageData = await page.evaluate((emailRegex) => {
      const regex = new RegExp(emailRegex, 'g');
      const bodyText = document.body.innerText;
      const htmlContent = document.body.innerHTML;
      
      // Find emails in text and HTML
      const textEmails = bodyText.match(regex) || [];
      const htmlEmails = htmlContent.match(regex) || [];
      const allEmails = [...new Set([...textEmails, ...htmlEmails])];
      
      // Get job title
      const h1 = document.querySelector('h1');
      const jobTitle = h1 ? h1.innerText.trim() : '';
      
      // Get company name
      let companyName = '';
      const companyLink = document.querySelector('a[href*="/unternehmen/"]');
      if (companyLink) {
        companyName = companyLink.innerText.trim();
      }
      
      return {
        emails: allEmails,
        jobTitle,
        companyName
      };
    }, EMAIL_REGEX.source);
    
    // Try to find and click "Jetzt bewerben" button
    try {
      // Look for apply button with multiple selectors
      const applySelectors = [
        'a[href*="apply"]',
        'a:has-text("Jetzt bewerben")',
        'button:has-text("Jetzt bewerben")',
        'a.apply-button',
        '[class*="apply"]',
        '[class*="bewerben"]'
      ];
      
      let applyButton = null;
      for (const selector of applySelectors) {
        try {
          applyButton = await page.$(selector);
          if (applyButton) break;
        } catch (e) {}
      }
      
      if (applyButton) {
        // Get href before clicking
        const href = await page.evaluate(el => el.href || '', applyButton);
        
        // Check if it's a mailto link
        if (href && href.startsWith('mailto:')) {
          const email = href.replace('mailto:', '').split('?')[0].toLowerCase();
          if (!pageData.emails.includes(email)) {
            pageData.emails.push(email);
          }
        } else {
          // Click the button and wait for modal/new content
          await applyButton.click();
          await page.waitForTimeout(1500);
          
          // Extract emails from new content (modal or redirected page)
          const newEmails = await page.evaluate((emailRegex) => {
            const regex = new RegExp(emailRegex, 'g');
            const bodyText = document.body.innerText;
            const htmlContent = document.body.innerHTML;
            const textEmails = bodyText.match(regex) || [];
            const htmlEmails = htmlContent.match(regex) || [];
            return [...new Set([...textEmails, ...htmlEmails])];
          }, EMAIL_REGEX.source);
          
          newEmails.forEach(email => {
            if (!pageData.emails.includes(email)) {
              pageData.emails.push(email);
            }
          });
        }
      }
    } catch (e) {
      // Button interaction failed, continue with what we have
    }
    
    return pageData;
    
  } catch (error) {
    return null;
  }
}

async function scrapeEmails(maxListings = 20, targetEmails = 20) {
  console.log('Starting browser...');
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080 });
  
  const emailData = [];
  const seenEmails = new Set();
  const SAVE_INTERVAL = 25; // Save every 25 emails for faster saves

  try {
    // Step 1: Collect job listing URLs
    const jobUrls = await collectJobListings(page, maxListings);
    console.log(`\n✓ Collected ${jobUrls.length} job listing URLs\n`);
    
    if (jobUrls.length === 0) {
      console.log('No job listings found. The website structure may have changed.');
      return emailData;
    }
    
    // Step 2: Visit each job and extract emails
    console.log('Step 2: Extracting emails from job listings...\n');
    
    for (let i = 0; i < jobUrls.length; i++) {
      // Stop if we've reached target
      if (emailData.length >= targetEmails) {
        console.log(`\n✓ Reached target of ${targetEmails} emails! Stopping...`);
        break;
      }
      
      const jobUrl = jobUrls[i];
      
      try {
        const jobData = await extractEmailFromJobPage(page, jobUrl);
      
        if (jobData && jobData.emails.length > 0) {
          for (const email of jobData.emails) {
            const cleanEmail = email.toLowerCase().trim();
            
            // Filter out invalid emails
            if (!seenEmails.has(cleanEmail) && 
                !cleanEmail.includes('example.com') &&
                !cleanEmail.includes('test.com') &&
                cleanEmail.includes('@')) {
              seenEmails.add(cleanEmail);
              emailData.push({
                email: cleanEmail,
                jobTitle: jobData.jobTitle || 'N/A',
                companyName: jobData.companyName || 'N/A',
                sourceUrl: jobUrl
              });
              console.log(`✓ [${emailData.length}/${targetEmails}] ${cleanEmail}`);
              
              // Save immediately after each email
              await saveToExcel(emailData, 'azubi_emails.xlsx');
              
              // Stop if reached target
              if (emailData.length >= targetEmails) {
                break;
              }
            }
          }
        }
      } catch (error) {
        // Skip failed pages silently
      }
    }

  } catch (error) {
    console.error('\n⚠ Error occurred! Saving collected data before exit...');
    if (emailData.length > 0) {
      await saveToExcel(emailData, 'azubi_emails_backup.xlsx');
      console.log(`✓ Backup saved: ${emailData.length} emails in azubi_emails_backup.xlsx`);
    }
    throw error;
  } finally {
    await browser.close();
  }

  return emailData;
}

async function saveToExcel(emailData, filename = 'azubi_emails.xlsx') {
  try {
    // Prepare data for Excel
    const data = emailData.map((item, index) => ({
      'No.': index + 1,
      'Email': item.email,
      'Company Name': item.companyName || 'N/A',
      'Job Title': item.jobTitle || 'N/A',
      'Domain': item.email.split('@')[1],
      'Source URL': item.sourceUrl,
      'Scraped Date': new Date().toISOString().split('T')[0]
    }));

    // Create workbook and worksheet
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(data);

    // Set column widths
    ws['!cols'] = [
      { wch: 5 },   // No.
      { wch: 35 },  // Email
      { wch: 30 },  // Company Name
      { wch: 50 },  // Job Title
      { wch: 25 },  // Domain
      { wch: 60 },  // Source URL
      { wch: 15 }   // Scraped Date
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Job Emails');
    
    // Write to file
    XLSX.writeFile(wb, filename);
  } catch (error) {
    console.error(`Error saving to Excel: ${error.message}`);
  }
}

// Main execution
(async () => {
  const maxJobListings = 20; // Collect only 20 job URLs
  const targetEmails = 20; // Stop after 20 emails

  console.log('='.repeat(70));
  console.log('Azubi.de Job Application Email Scraper');
  console.log('='.repeat(70));
  console.log(`Target URL: https://www.azubi.de/`);
  console.log(`Target emails: ${targetEmails}`);
  console.log('='.repeat(70) + '\n');

  try {
    const emailData = await scrapeEmails(maxJobListings, targetEmails);
    
    console.log('\n' + '='.repeat(70));
    console.log(`✓ RESULTS: Found ${emailData.length} unique email(s)`);
    console.log('='.repeat(70));
    
    if (emailData.length > 0) {
      // Final save
      console.log(`\n💾 Final save: ${emailData.length} emails...`);
      await saveToExcel(emailData);
      
      console.log('\n' + '='.repeat(70));
      console.log('✓ Scraping completed successfully!');
      console.log(`✓ Total emails collected: ${emailData.length}`);
      console.log('✓ Check azubi_emails.xlsx for results');
      console.log('='.repeat(70));
      
      // Show sample of results
      console.log('\nSample of collected emails:');
      emailData.slice(0, 10).forEach((item, i) => {
        console.log(`${i + 1}. ${item.email} - ${item.companyName}`);
      });
      if (emailData.length > 10) {
        console.log(`... and ${emailData.length - 10} more emails`);
      }
    } else {
      console.log('\n⚠ No emails found in job listings.');
      console.log('This could mean:');
      console.log('- Job listings don\'t contain direct email addresses');
      console.log('- Emails are hidden behind application forms');
      console.log('- Website structure has changed');
    }

  } catch (error) {
    console.error('\n✗ Error during scraping:', error);
    console.error(error.stack);
  }
})();
