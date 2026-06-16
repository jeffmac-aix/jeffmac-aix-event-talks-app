import os
import requests
import datetime
import hashlib
from bs4 import BeautifulSoup
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

# In-memory cache for the parsed updates
cache = {
    "data": None,
    "last_fetched": None
}

def clean_text(text):
    """Clean up whitespaces and newlines in extracted text."""
    if not text:
        return ""
    # Replace multiple whitespaces with single space
    cleaned = " ".join(text.split())
    return cleaned

def parse_release_notes(xml_content):
    """Parse Google Cloud BigQuery RSS feed into structured JSON."""
    soup = BeautifulSoup(xml_content, "xml")
    
    feed_title = soup.find("title").text if soup.find("title") else "BigQuery Release Notes"
    entries = soup.find_all("entry")
    
    all_updates = []
    
    for entry in entries:
        date_str = entry.find("title").text.strip() if entry.find("title") else "Unknown Date"
        updated_raw = entry.find("updated").text.strip() if entry.find("updated") else ""
        entry_id = entry.find("id").text.strip() if entry.find("id") else ""
        
        content_element = entry.find("content")
        if not content_element:
            continue
            
        content_html = content_element.text
        content_soup = BeautifulSoup(content_html, "html.parser")
        
        current_type = "Update"
        current_elements = []
        
        # We iterate through elements and group them by <h3> tags
        for elem in content_soup.children:
            if elem.name == 'h3':
                # Save previous update if it exists
                if current_elements:
                    add_update_item(all_updates, date_str, updated_raw, entry_id, current_type, current_elements)
                
                # Start new update
                current_type = elem.text.strip()
                current_elements = []
            elif current_type:
                if elem.name:
                    current_elements.append(str(elem))
                elif elem.strip():
                    current_elements.append(str(elem))
                    
        # Add the last update of this entry
        if current_elements:
            add_update_item(all_updates, date_str, updated_raw, entry_id, current_type, current_elements)
            
    return {
        "feed_title": feed_title,
        "updates": all_updates
    }

def add_update_item(updates_list, date_str, updated_raw, entry_id, update_type, elements):
    html_content = "".join(elements).strip()
    
    # Extract clean text for tweeting
    elem_soup = BeautifulSoup(html_content, "html.parser")
    text_content = clean_text(elem_soup.get_text())
    
    # Generate a unique sub-ID for selecting specific updates
    sub_id = hashlib.md5(f"{entry_id}-{update_type}-{text_content[:30]}".encode('utf-8')).hexdigest()
    
    # Create tweet template
    # Type icon mapping
    icon_map = {
        "Feature": "🚀",
        "Issue": "⚠️",
        "Deprecation": "🛑",
        "Changed": "🔄",
        "Note": "📝",
        "Breaking Change": "💥"
    }
    icon = icon_map.get(update_type, "📢")
    
    # Clean text to fit tweet
    tweet_text = text_content
    # Truncate text content if it's too long, leaving room for type, date, hashtag and link
    # Max length: 280. Icon + type + date + hashtag = ~60-70 chars. Leave 180 for text.
    max_text_len = 180
    if len(tweet_text) > max_text_len:
        tweet_text = tweet_text[:max_text_len-3] + "..."
        
    tweet_template = f"{icon} BigQuery {update_type} ({date_str}): {tweet_text} #BigQuery #GoogleCloud"
    
    updates_list.append({
        "id": sub_id,
        "date": date_str,
        "updated_iso": updated_raw,
        "type": update_type,
        "html_content": html_content,
        "text_content": text_content,
        "tweet_template": tweet_template
    })

def fetch_feed(force=False):
    """Fetch and parse feed, using cache if available."""
    global cache
    now = datetime.datetime.now()
    
    # Cache for 10 minutes unless forced
    if not force and cache["data"] is not None and cache["last_fetched"] is not None:
        age = (now - cache["last_fetched"]).total_seconds()
        if age < 600:
            return cache["data"], False
            
    try:
        response = requests.get(FEED_URL, timeout=15)
        response.raise_for_status()
        parsed_data = parse_release_notes(response.content)
        
        # Update cache
        cache["data"] = parsed_data
        cache["last_fetched"] = now
        return parsed_data, True
    except Exception as e:
        # If fetch fails but we have cached data, return cache
        if cache["data"] is not None:
            return cache["data"], False
        raise e

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/release-notes')
def get_release_notes():
    force_refresh = request.args.get('refresh', 'false').lower() == 'true'
    try:
        data, was_fetched = fetch_feed(force=force_refresh)
        return jsonify({
            "status": "success",
            "last_fetched": cache["last_fetched"].isoformat() if cache["last_fetched"] else None,
            "feed_title": data["feed_title"],
            "updates": data["updates"],
            "fetched_new": was_fetched
        })
    except Exception as e:
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500

if __name__ == '__main__':
    # Default Flask port is 5000
    app.run(debug=True, host='0.0.0.0', port=5050)
