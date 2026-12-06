import os

MUSIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "KOnNaviCompanion", "Music")

def download_and_extract():
    os.makedirs(MUSIC_DIR, exist_ok=True)
    dat = os.path.join(MUSIC_DIR, "music_assets.dat")
    if os.path.exists(dat):
        os.remove(dat)
    print("[*] Built-in K-ON! music embedding disabled (user-imported mode). Skipping 464MB archive.")

if __name__ == "__main__":
    download_and_extract()
