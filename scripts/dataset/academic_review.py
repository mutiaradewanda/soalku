"""Independent, bounded mathematics checks. Unknown grammar is never approval.

Returns a unique independently derived option, an inconsistency, or no decision.
All calculations use exact rational arithmetic; no evaluation of arbitrary code.
"""
from __future__ import annotations
import ast
import math
import re
import unicodedata
from collections import Counter
from fractions import Fraction

NUM = r"-?\d+(?:[.,]\d+)?(?:/\d+)?"
EXPR = r"[0-9xXyYzZmMnNaAbB+−\-*/×÷^()., \t²³]+"

def normalize(s):
    return unicodedata.normalize("NFKC", s.replace("²","^2").replace("³","^3")).replace("−","-").strip()

def val(s):
    s=normalize(s).strip()
    if re.fullmatch(r"\d+ \d+/\d+",s):
        a,b=s.split()
        return Fraction(a)+Fraction(b)
    if s.endswith("%"):
        n=val(s[:-1])
        return n/100 if n is not None else None
    s=re.sub(r"(?<=\d)\.(?=\d{3}(?:\D|$))","",s).replace(",",".")
    try:
        if not re.fullmatch(r"-?\d+(?:\.\d+)?(?:/\d+)?",s): return None
        return Fraction(s)
    except (ValueError,ZeroDivisionError):return None

def poly(s, var="x"):
    """Small polynomial as degree -> Fraction; rejects rational functions."""
    s=normalize(s).lower().strip().replace(",",".").replace("^","**").replace("×","*")
    if len(s)>120 or not re.fullmatch(r"[\d+"+var+r"\-*/(). ]+",s):return None
    s=re.sub(r"(?<=[0-9)])(?=["+var+r"(])","*",s)
    s=re.sub(r"(?<="+var+r")(?=\()","*",s)
    def add(a,b):
        c=a.copy()
        for k,v in b.items():c[k]=c.get(k,Fraction(0))+v
        return {k:v for k,v in c.items() if v}
    def mul(a,b):
        c={}
        for k,v in a.items():
            for l,w in b.items():
                if k+l>12:raise ValueError
                c[k+l]=c.get(k+l,Fraction(0))+v*w
        return {k:v for k,v in c.items() if v}
    def walk(n):
        if isinstance(n,ast.Expression):return walk(n.body)
        if isinstance(n,ast.Constant) and type(n.value) in (int,float):return {0:Fraction(str(n.value))}
        if isinstance(n,ast.Name) and n.id==var:return {1:Fraction(1)}
        if isinstance(n,ast.UnaryOp) and type(n.op) in (ast.UAdd,ast.USub):
            return {k:(-v if isinstance(n.op,ast.USub) else v) for k,v in walk(n.operand).items()}
        if isinstance(n,ast.BinOp):
            a,b=walk(n.left),walk(n.right)
            if isinstance(n.op,ast.Add):return add(a,b)
            if isinstance(n.op,ast.Sub):return add(a,{k:-v for k,v in b.items()})
            if isinstance(n.op,ast.Mult):return mul(a,b)
            if isinstance(n.op,ast.Div) and set(b)=={0} and b[0]:return {k:v/b[0] for k,v in a.items()}
            if isinstance(n.op,ast.Pow) and set(b)=={0} and b[0].denominator==1 and 0<=b[0]<=12:
                out={0:Fraction(1)}
                for _ in range(int(b[0])):out=mul(out,a)
                return out
        raise ValueError
    try:return {k:v for k,v in walk(ast.parse(s,mode="eval")).items() if v}
    except (ValueError,SyntaxError,ZeroDivisionError,OverflowError,RecursionError):return None

def at(p,x):return sum((v*x**k for k,v in p.items()),Fraction(0))
def deriv(p):return {k-1:k*v for k,v in p.items() if k}
def subtract(p,q):
    return {k:v for k in p.keys()|q.keys() if (v:=p.get(k,0)-q.get(k,0))}
def unique(opts,key,parse,wanted,rule):
    values={k:parse(v) for k,v in opts.items()}
    if any(v is None for v in values.values()):return None
    matches=[k for k,v in values.items() if v==wanted]
    return ('verified' if matches==[key] else 'math_key_mismatch_or_ambiguous',rule,matches)
def nums(s):
    if not re.fullmatch(r"\d+(?:\s*,?\s*(?:dan\s+)?\d+)+",s):return None
    return [int(x) for x in re.findall(r"\d+",s)]
def ints(s):
    s=s.strip().strip("{}")
    if not re.fullmatch(r"-?\d+(?:\s*,\s*-?\d+)*",s):return None
    v=[int(x) for x in re.findall(r"-?\d+",s)]
    return frozenset(v) if len(set(v))==len(v) else None
def coordinate(s):
    m=re.fullmatch(r"\(\s*(-?\d+(?:/\d+)?)\s*,\s*(-?\d+(?:/\d+)?)\s*\)",s.strip())
    return tuple(Fraction(v) for v in m.groups()) if m else None
def rational_power(s):
    s=normalize(s)
    # Natural-language division between fractions has explicit operand boundaries.
    if re.search(r"(?i)\b(?:dibagi|per)\b",s) and ("/" in s or "pangkat" in s.lower()):
        m=re.fullmatch(r"(-?\d+/\d+)\s+dibagi\s+(-?\d+/\d+)",s)
        if m:
            a,b=map(val,m.groups())
            return a/b if b else None
        return None
    s=re.sub(r"(?i)\bpangkat\b","^",s)
    s=re.sub(r"(?i)\b(?:dikalikan|dikali|kali)\b","*",s)
    s=re.sub(r"(?i)\b(?:dibagi|per)\b","/",s)
    s=re.sub(r"(?i)\b(?:ditambah|tambah)\b","+",s)
    s=re.sub(r"(?i)\b(?:dikurangi|dikurang|kurang)\b","-",s)
    s=s.replace("×","*").replace("÷","/").replace(",",".")
    p=poly(s)
    return p.get(0,Fraction(0)) if p is not None and all(k==0 for k in p) else None

def review(question,opts,key):
    q=normalize(question).lower().rstrip(" .?…")
    if len(q)>550 or "\n" in q or re.search(r"\b(?:kecuali|bukan)\b",q):return None
    u=lambda target,rule,parser=val:unique(opts,key,parser,target,rule)
    # Statements recognized by a full grammar only, never substring calculation.
    m=re.fullmatch(r"(?:berapakah )?(?:bentuk|nilai) (pecahan(?: biasa)?|desimal|persen) (?:yang senilai dengan|dari)(?: pecahan| bilangan)? ("+NUM+r"%?)\s*(?:adalah)?",q)
    if m:
        wanted=val(m[2])
        if wanted is not None:
            kind=m[1]
            def fmt(s):
                s=s.strip()
                if kind.startswith("pecahan") and "/" not in s and val(s) not in (0,1):return ("other",s)
                if kind=="persen" and not s.endswith("%"):return ("other",s)
                if kind=="desimal" and re.search(r"[/％%]",s):return ("other",s)
                return val(s)
            return u(wanted,"fraction_decimal_percent",fmt)
    m=re.fullmatch(r"(?:manakah|manakah (?:pecahan|bilangan) (?:di bawah ini|berikut)|di antara bilangan-bilangan berikut, manakah|manakah pecahan di bawah ini) yang (?:nilainya )?paling (kecil|besar)",q)
    if m:
        vs=[val(v) for v in opts.values()]
        if all(v is not None for v in vs):return u((min if m[1]=="kecil" else max)(vs),"numeric_order")
    m=re.fullmatch(r"(?:hasil dari|nilai dari) (?:perpangkatan |perkalian perpangkatan |penjumlahan |pengurangan |perkalian |pembagian )?([\d+\-/×÷*^()., a-z]+) (?:adalah|=)",q)
    if m and re.search(r"\d",m[1]) and not re.search(r"\b(?:akar|log)\b",m[1]):
        w=rational_power(m[1])
        if w is not None:return u(w,"arithmetic_power",rational_power)
    m=re.fullmatch(r"(?:(?:faktor persekutuan terbesar \(fpb\)|fpb)|(kelipatan persekutuan terkecil \(kpk\)|kpk)) dari(?: bilangan)? (.+?) adalah",q)
    if m:
        ns=nums(m[2])
        if ns and min(ns)>0:return u((math.lcm if m[1] else math.gcd)(*ns),"gcd_lcm")
    m=re.fullmatch(r"(?:semua )?faktor (?:dari |persekutuan dari )(?:bilangan )?(.+?) adalah",q)
    if m:
        ns=nums(m[1]) if not m[1].isdigit() else [int(m[1])]
        if ns and 0<min(ns)<=10000:
            n=math.gcd(*ns)
            return u(frozenset(i for i in range(1,n+1) if n%i==0),"factors",ints)
    m=re.fullmatch(r"(?:berapa(?:kah)? )?(?:nilai dari )?(\d+)!\s*(?:adalah)?",q)
    if m and 0<=int(m[1])<=100:return u(math.factorial(int(m[1])),"factorial")
    m=re.fullmatch(r"(?:berapa(?:kah)? )?nilai dari ([cp])\(\s*(\d+),\s*(\d+)\s*\)(?: adalah)?",q)
    if m:
        n,r=int(m[2]),int(m[3])
        if 0<=r<=n<=100:return u((math.comb if m[1]=='c' else math.perm)(n,r),"combinatorics")
    m=re.fullmatch(r"(?:berapa banyak|banyak(?:nya)?) susunan (?:kata|huruf)(?: yang berbeda)?(?: yang dapat dibentuk)? dari (?:semua huruf pada )?kata\s*([a-z]+)(?: adalah)?",q)
    if m:
        w=m[1]
        if len(w)<=30:return u(math.factorial(len(w))//math.prod(math.factorial(n) for n in Counter(w).values()),"multiset_permutations")
    m=re.fullmatch(r"(?:berapa banyak cara duduk|banyak cara duduk) (\d+) orang pada sebuah meja bundar",q)
    if m and 1<=int(m[1])<=50:return u(math.factorial(int(m[1])-1),"circular_permutations")
    m=re.fullmatch(r"(?:nilai ([a-z]) yang memenuhi persamaan|(?:hasil )?penyelesaian dari(?: persamaan)?) (.+?)\s*=\s*(.+?) adalah",q)
    if m:
        expr=m[2]+m[3]
        variables=set(re.findall(r"[a-z]",expr))
        if len(variables)==1:
            v=next(iter(variables))
            if m[1] and m[1]!=v:return None
            # 1/2(x...) is ambiguous in plain text; never assume binding.
            if re.search(r"/\s*\d+\s*\(",expr):return None
            a,b=poly(m[2],v),poly(m[3],v)
            if a is not None and b is not None:
                p=subtract(a,b)
                if max(p,default=0)==1:return u(-p.get(0,0)/p[1],"linear_equation")
    m=re.fullmatch(r"(?:himpunan penyelesaian|akar-akar) dari persamaan kuadrat (.+?)\s*=\s*0 adalah",q)
    if m:
        p=poly(m[1])
        if p is not None and max(p,default=0)==2:
            a,b,c=p[2],p.get(1,0),p.get(0,0);d=b*b-4*a*c
            if d>=0:
                d=Fraction(d);n,h=math.isqrt(d.numerator),math.isqrt(d.denominator)
                if n*n==d.numerator and h*h==d.denominator:
                    s=Fraction(n,h); roots=frozenset([(-b+s)/(2*a),(-b-s)/(2*a)])
                    def parse(v):
                        v=v.strip().strip("{}")
                        parts=re.split(r"\s*,\s*|\s+dan\s+",v)
                        ns=[val(n) for n in parts]
                        return frozenset(ns) if len(parts)<=2 and None not in ns else None
                    return u(roots,"quadratic_roots",parse)
    m=re.fullmatch(r"(?:koordinat titik puncak dari fungsi kuadrat|nilai (minimum|maksimum) (?:dari )?fungsi(?: kuadrat)?) f\(x\)\s*=\s*(.+?) adalah",q)
    if m:
        p=poly(m[2])
        if p is not None and max(p,default=0)==2:
            x=-p.get(1,Fraction(0))/(2*p[2]);y=at(p,x)
            if not m[1]:return u((x,y),"quadratic_vertex",coordinate)
            if (p[2]>0 and m[1]=="minimum") or (p[2]<0 and m[1]=="maksimum"):return u(y,"quadratic_extremum")
    m=re.fullmatch(r"(?:apakah|berapa(?:kah)?) derajat dari (?:polinomial|suku banyak) [pf]\(x\)\s*=\s*(.+)",q)
    if m:
        p=poly(m[1])
        if p:return u(max(p),"polynomial_degree")
    m=re.fullmatch(r"gradien dari garis yang persamaannya y\s*=\s*(.+?) adalah",q)
    if m:
        p=poly(m[1])
        if p is not None and max(p,default=0)<=1:return u(p.get(1,Fraction(0)),"line_gradient")
    m=re.fullmatch(r"turunan (pertama|kedua) dari f\(x\)\s*=\s*(.+?) adalah(?: f'\(x\)\s*=)?",q)
    if m:
        p=poly(m[2])
        if p is not None:return u(deriv(p) if m[1]=="pertama" else deriv(deriv(p)),"polynomial_derivative",poly)
    m=re.fullmatch(r"antiturunan dari fungsi f\(x\)\s*=\s*(.+?) adalah",q)
    if m:
        p=poly(m[1])
        if p is not None:
            def parse(v):
                v=normalize(v)
                if not re.search(r"\+\s*C$",v):return ("missing_constant",v)
                w=poly(re.sub(r"\+\s*C$","",v))
                return deriv(w) if w is not None else None
            return u(p,"polynomial_antiderivative",parse)
    m=re.fullmatch(r"nilai dari lim \(x\s*->\s*(-?\d+)\)\s*(.+?) adalah",q)
    if m:
        p=poly(m[2])
        if p is not None:return u(at(p,Fraction(m[1])),"continuous_polynomial_limit")
    m=re.fullmatch(r"nilai dari ∫ dari (-?\d+) sampai (-?\d+) (.+?) dx adalah",q)
    if m:
        p=poly(m[3])
        if p is not None:
            a,b=Fraction(m[1]),Fraction(m[2]);w={k+1:v/(k+1) for k,v in p.items()}
            return u(at(w,b)-at(w,a),"polynomial_definite_integral")
    m=re.fullmatch(r"jika titik [a-z](\(\s*-?\d+\s*,\s*-?\d+\s*\)) ditranslasikan oleh t\s*=\s*(\(\s*-?\d+\s*,\s*-?\d+\s*\)), maka koordinat bayangan titik [a-z] adalah",q)
    if m:
        a,b=coordinate(m[1]),coordinate(m[2])
        if a and b:return u(tuple(x+y for x,y in zip(a,b)),"translation",coordinate)
    return None
