CREATE TABLE vl_material(
 id VARCHAR(190) PRIMARY KEY, suite VARCHAR(48) NOT NULL, family VARCHAR(160) NOT NULL,
 lang VARCHAR(60) NOT NULL, title VARCHAR(180) NOT NULL, pair_key VARCHAR(128) NOT NULL,
 revision VARCHAR(128) NOT NULL, recorded BOOLEAN NOT NULL, payload JSON NOT NULL,
 INDEX material_filter(suite,recorded,lang), INDEX pair_group(suite,pair_key)
) ENGINE=InnoDB;
CREATE TABLE vl_annotation(
 id VARCHAR(100) NOT NULL, version INT NOT NULL, kind VARCHAR(30) NOT NULL, title VARCHAR(180) NOT NULL,
 payload JSON NOT NULL, created TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(id,version), INDEX annotation_type(kind,id,version)
) ENGINE=InnoDB;
CREATE TABLE vl_prepared(
 material_id VARCHAR(190) NOT NULL, sample_id VARCHAR(80) NOT NULL,
 PRIMARY KEY(material_id,sample_id), FOREIGN KEY (sample_id) REFERENCES vl_sample(id)
) ENGINE=InnoDB;
CREATE TABLE vl_holdout(
 family VARCHAR(100) PRIMARY KEY, split_name VARCHAR(20) NOT NULL, used_job CHAR(36),
 updated TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
CREATE TABLE vl_family_member(
 sample_id VARCHAR(80) PRIMARY KEY, family VARCHAR(100) NOT NULL, 
 FOREIGN KEY (sample_id) REFERENCES vl_sample(id), FOREIGN KEY(family) REFERENCES vl_holdout(family)
) ENGINE=InnoDB;
